"""Knowledge base loading and lexical retrieval for /v1/chat (WP-14a).

Every `##` section of knowledge/*.md is one passage with the stable id `<file>#<heading-slug>`.
Retrieval is character TF-IDF, so it needs no network and no API key; dense retrieval comes in 14b.
"""

import hashlib
import json
import logging
import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import linear_kernel

from app.preprocess import normalize

logger = logging.getLogger("ml-api")

# services/ml-api/knowledge in a checkout, /srv/knowledge in the image.
DEFAULT_KNOWLEDGE_DIR = Path(__file__).resolve().parents[2] / "knowledge"
THRESHOLDS_FILE = "thresholds.json"
LEXICAL = "lexical"
TOP_K = 3
# Used until `python -m eval.run_eval --calibrate` has written knowledge/thresholds.json.
DEFAULT_T_RET = 0.15
DEFAULT_T_OOS = 0.6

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


def load_thresholds(directory: Path, knowledge_version: str) -> Thresholds:
    try:
        data = json.loads((directory / THRESHOLDS_FILE).read_text(encoding="utf-8"))
        lexical = data["models"][LEXICAL]
        thresholds = Thresholds(t_ret=float(lexical["t_ret"]), t_oos=float(data.get("t_oos", DEFAULT_T_OOS)))
        calibrated_on = lexical.get("knowledge_version")
    except Exception as exc:
        logger.warning("no calibrated threshold (%s), using t_ret=%s", type(exc).__name__, DEFAULT_T_RET)
        return Thresholds()
    if calibrated_on != knowledge_version:
        logger.warning("threshold was calibrated on knowledge %s, loaded %s", calibrated_on, knowledge_version)
    return thresholds
