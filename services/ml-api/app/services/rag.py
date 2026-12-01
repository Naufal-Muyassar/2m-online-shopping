"""Knowledge base loading and retrieval for /v1/chat (WP-14a, WP-14b).

Every `##` section of knowledge/*.md is one passage with the stable id `<file>#<heading-slug>`.
Lexical retrieval (character TF-IDF) needs no network and is always there. Dense retrieval (embeddings
in FAISS) is built in the background and only used once calibrated; any failure goes back to lexical.
"""

import hashlib
import json
import logging
import re
import threading
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import linear_kernel

from app.preprocess import normalize
from app.services.llm import Embedder, QuotaExceeded
from app.services.resilience import CircuitBreaker

logger = logging.getLogger("ml-api")

# services/ml-api/knowledge in a checkout, /srv/knowledge in the image.
DEFAULT_KNOWLEDGE_DIR = Path(__file__).resolve().parents[2] / "knowledge"
THRESHOLDS_FILE = "thresholds.json"
LEXICAL = "lexical"
TOP_K = 3
# Used until `python -m eval.run_eval --calibrate` has written knowledge/thresholds.json.
DEFAULT_T_RET = 0.15
DEFAULT_T_OOS = 0.6
# Building the index is not on a request, so it may take longer than a query.
BUILD_TIMEOUT = 60.0

_HEADING = re.compile(r"^##\s+(.+?)\s*$")
_FRONT_MATTER = re.compile(r"\A---\n(.*?)\n---\n", re.DOTALL)


@dataclass(frozen=True)
class Passage:
    id: str
    title: str
    body: str
    branch_id: str | None = None


@dataclass(frozen=True)
class Hit:
    passage: Passage
    score: float


@dataclass(frozen=True)
class Thresholds:
    t_ret: float = DEFAULT_T_RET
    t_oos: float = DEFAULT_T_OOS
    # None: not calibrated for the embedding model, so dense retrieval stays off.
    t_dense: float | None = None


def slugify(text: str) -> str:
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", ascii_text.lower()).strip("-")


def split_document(stem: str, text: str) -> list[Passage]:
    branch_id = None
    front = _FRONT_MATTER.match(text)
    if front:
        text = text[front.end() :]
        for line in front.group(1).splitlines():
            key, _, value = line.partition(":")
            if key.strip() == "branch_id":
                # A typo here would silently hide the file from every branch, so it must parse.
                branch_id = str(UUID(value.strip()))

    sections: list[tuple[str, list[str]]] = []
    for line in text.splitlines():
        heading = _HEADING.match(line)
        if heading:
            sections.append((heading.group(1), []))
        elif sections:
            sections[-1][1].append(line)

    passages = []
    for title, lines in sections:
        body = "\n".join(lines).strip()
        if body:
            passages.append(Passage(f"{stem}#{slugify(title)}", title, body, branch_id))
    return passages


@dataclass(frozen=True)
class KnowledgeBase:
    passages: tuple[Passage, ...]
    version: str
    vectorizer: TfidfVectorizer
    matrix: object

    def search(self, query: str, branch_id: str | None = None, top_k: int = TOP_K) -> list[Hit]:
        """Best passages first. Branch-specific passages are only visible to their own branch."""
        scores = linear_kernel(self.vectorizer.transform([normalize(query)]), self.matrix)[0]
        hits = [
            Hit(passage, float(score))
            for passage, score in zip(self.passages, scores)
            if passage.branch_id is None or passage.branch_id == branch_id
        ]
        return sorted(hits, key=lambda hit: hit.score, reverse=True)[:top_k]


def build_knowledge_base(directory: Path) -> KnowledgeBase:
    files = sorted(p for p in directory.glob("*.md") if p.name.lower() != "readme.md")
    digest = hashlib.sha256()
    passages: list[Passage] = []
    for path in files:
        # Normalized line endings: the version must be the same on Windows and in the image.
        text = path.read_text(encoding="utf-8-sig").replace("\r\n", "\n")
        digest.update(f"{path.name}\0{text}\0".encode())
        passages.extend(split_document(path.stem, text))
    if not passages:
        raise ValueError("no passages: knowledge/*.md needs at least one `##` section with text")
    ids = [p.id for p in passages]
    duplicates = sorted({i for i in ids if ids.count(i) > 1})
    if duplicates:
        raise ValueError(f"duplicate passage ids: {duplicates}")

    vectorizer = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True)
    matrix = vectorizer.fit_transform([normalize(f"{p.title} {p.body}") for p in passages])
    return KnowledgeBase(tuple(passages), digest.hexdigest()[:12], vectorizer, matrix)


def load_knowledge_base(directory: Path) -> KnowledgeBase | None:
    """None when there is nothing to answer from: the service still starts, /v1/chat answers 503."""
    try:
        return build_knowledge_base(directory)
    except Exception:
        logger.exception("no usable knowledge base in %s", directory)
        return None


def load_thresholds(directory: Path, knowledge_version: str, embed_model: str | None = None) -> Thresholds:
    try:
        data = json.loads((directory / THRESHOLDS_FILE).read_text(encoding="utf-8"))
        models = data["models"]
        t_oos = float(data.get("t_oos", DEFAULT_T_OOS))
    except Exception as exc:
        logger.warning("no calibrated threshold (%s), using t_ret=%s", type(exc).__name__, DEFAULT_T_RET)
        return Thresholds()

    def read(model: str) -> float | None:
        try:
            value = float(models[model]["t_ret"])
            calibrated_on = models[model].get("knowledge_version")
        except Exception:
            logger.warning("no calibrated threshold for %s", model)
            return None
        if calibrated_on != knowledge_version:
            logger.warning(
                "threshold of %s was calibrated on knowledge %s, loaded %s", model, calibrated_on, knowledge_version
            )
        return value

    lexical = read(LEXICAL)
    return Thresholds(
        t_ret=DEFAULT_T_RET if lexical is None else lexical,
        t_oos=t_oos,
        t_dense=read(embed_model) if embed_model else None,
    )


class DenseIndex:
    """Cosine similarity over embeddings (FAISS inner product on normalized vectors)."""

    def __init__(self, passages: tuple[Passage, ...], embedder: Embedder, breaker: CircuitBreaker) -> None:
        self.passages = passages
        self.embedder = embedder
        self.breaker = breaker
        self._index = None
        self._lock = threading.Lock()
        self._thread: threading.Thread | None = None

    @property
    def ready(self) -> bool:
        return self._index is not None

    def start_build(self) -> None:
        """Builds in the background so neither boot nor a request waits for the embedding provider."""
        with self._lock:
            if self.ready or (self._thread and self._thread.is_alive()):
                return
            self._thread = threading.Thread(target=self.build, daemon=True)
            self._thread.start()

    def wait(self, timeout: float | None = None) -> None:
        if self._thread:
            self._thread.join(timeout)

    def build(self) -> None:
        if not self.breaker.allow():
            return
        try:
            import faiss  # Imported here so a lexical-only service does not pay for it.

            texts = [f"{p.title}. {p.body}" for p in self.passages]
            vectors = self._matrix(self.embedder.embed(texts, query=False, timeout=BUILD_TIMEOUT))
            index = faiss.IndexFlatIP(vectors.shape[1])
            index.add(vectors)
        except Exception as exc:
            self._failed("build", exc)
            return
        self.breaker.success()
        self._index = index
        logger.info("dense index ready: %d passages, %s", len(self.passages), self.embedder.model)

    def search(self, query: str, branch_id: str | None, timeout: float, top_k: int = TOP_K) -> list[Hit] | None:
        """None when dense retrieval is not available right now."""
        if not self.ready:
            self.start_build()
            return None
        if not self.breaker.allow():
            return None
        try:
            vector = self._matrix(self.embedder.embed([query], query=True, timeout=timeout))
            # All passages are ranked, because the branch filter is applied afterwards.
            scores, order = self._index.search(vector, len(self.passages))
        except Exception as exc:
            self._failed("query", exc)
            return None
        self.breaker.success()
        hits = [
            Hit(self.passages[i], float(score))
            for score, i in zip(scores[0], order[0])
            if self.passages[i].branch_id is None or self.passages[i].branch_id == branch_id
        ]
        return hits[:top_k]

    def _failed(self, stage: str, exc: Exception) -> None:
        if isinstance(exc, QuotaExceeded):
            self.breaker.quota(exc.retry_after)
        else:
            self.breaker.failure()
        logger.warning("embedder failed at %s (%s)", stage, type(exc).__name__)

    @staticmethod
    def _matrix(vectors: list[list[float]]) -> np.ndarray:
        matrix = np.asarray(vectors, dtype="float32")
        norms = np.linalg.norm(matrix, axis=1, keepdims=True)
        return matrix / np.where(norms == 0, 1.0, norms)
