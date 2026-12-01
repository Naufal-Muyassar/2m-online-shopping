"""Calibrates the retrieval threshold of /v1/chat against the golden set (run from services/ml-api):

    python -m eval.run_eval --calibrate
    python -m eval.run_eval --calibrate --dense   # embedding model from EMBED_PROVIDER / EMBED_MODEL

faq.jsonl: {"question", "passage_ids"} for questions the knowledge answers.
oos.jsonl: {"question"} for questions it must refuse.
Picks the highest t_ret that keeps in-scope recall at 90% and writes knowledge/thresholds.json.
t_oos is not chosen here: its effect is only reported.
"""

import argparse
import json
import math
import sys
from collections.abc import Callable
from pathlib import Path

from app.core.config import load_settings
from app.services.chat import OUT_OF_SCOPE, clean_text
from app.services.intent import DEFAULT_MODEL_DIR, IntentModel, load_intent_model
from app.services.rag import (
    DEFAULT_KNOWLEDGE_DIR,
    DEFAULT_T_OOS,
    LEXICAL,
    THRESHOLDS_FILE,
    DenseIndex,
    Hit,
    KnowledgeBase,
    build_knowledge_base,
)
from app.services.llm import create_embedder
from app.services.resilience import CircuitBreaker

Search = Callable[[str], list[Hit]]

GOLDEN_DIR = Path(__file__).resolve().parent / "golden_set"
TARGET_RECALL = 0.9


def read_jsonl(path: Path) -> list[dict]:
    if not path.exists():
        return []
    return [json.loads(line) for line in path.read_text(encoding="utf-8-sig").splitlines() if line.strip()]


def top_hits(search: Search, question: str) -> tuple[float, set[str]]:
    hits = search(clean_text(question))
    return (hits[0].score if hits else 0.0), {hit.passage.id for hit in hits}


def pick_threshold(results: list[tuple[float, bool]], target: float = TARGET_RECALL) -> float | None:
    """results: (top-1 score, right passage in top 3). None when no positive threshold reaches the target."""
    needed = math.ceil(target * len(results))
    scores = sorted((score for score, found in results if found and score > 0), reverse=True)
    if needed == 0 or len(scores) < needed:
        return None
    # Rounded down so the question sitting on the boundary still passes.
    return math.floor(scores[needed - 1] * 10000) / 10000


def dense_search(knowledge: KnowledgeBase) -> tuple[str, Search]:
    settings = load_settings()
    embedder = create_embedder(
        settings.embed_provider, settings.embed_model, settings.ollama_url, settings.gemini_api_key
    )
    if embedder is None:
        raise ValueError("--dense needs EMBED_PROVIDER")
    index = DenseIndex(knowledge.passages, embedder, CircuitBreaker())
    index.build()
    if not index.ready:
        raise ValueError(f"could not build the dense index with {embedder.model}")

    def search(question: str) -> list[Hit]:
        hits = index.search(question, None, timeout=60.0)
        if hits is None:
            raise ValueError(f"embedder {embedder.model} is not available")
        return hits

    return embedder.model, search


def calibrate(
    knowledge: KnowledgeBase,
    faq: list[dict],
    oos: list[dict],
    intent_model: IntentModel | None,
    search: Search | None = None,
) -> dict:
    search = search or knowledge.search
    known = {p.id for p in knowledge.passages}
    unknown = sorted({i for row in faq for i in row["passage_ids"]} - known)
    if unknown:
        raise ValueError(f"faq.jsonl names passages that do not exist: {unknown}")

    def caught_by_intent(question: str) -> bool:
        if intent_model is None:
            return False
        prediction = intent_model.predict(clean_text(question))
        return prediction.intent == OUT_OF_SCOPE and prediction.confidence >= DEFAULT_T_OOS

    in_scope = []
    for row in faq:
        score, ids = top_hits(search, row["question"])
        in_scope.append((score, bool(ids & set(row["passage_ids"]))))
    t_ret = pick_threshold(in_scope)

    oos_answered = None
    if t_ret is not None:
        oos_answered = sum(
            top_hits(search, row["question"])[0] >= t_ret and not caught_by_intent(row["question"]) for row in oos
        )
    return {
        "t_ret": t_ret,
        "knowledge_version": knowledge.version,
        "faq": len(faq),
        "faq_right_passage_in_top3": sum(found for _, found in in_scope),
        "faq_refused_by_intent": sum(caught_by_intent(row["question"]) for row in faq),
        "oos": len(oos),
        "oos_refused_by_intent": sum(caught_by_intent(row["question"]) for row in oos),
        "oos_answered": oos_answered,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--calibrate", action="store_true", required=True)
    parser.add_argument("--dense", action="store_true", help="calibrate the embedding model, not lexical")
    parser.add_argument("--knowledge", type=Path, default=DEFAULT_KNOWLEDGE_DIR)
    parser.add_argument("--golden", type=Path, default=GOLDEN_DIR)
    parser.add_argument("--model-dir", type=Path, default=DEFAULT_MODEL_DIR)
    args = parser.parse_args(argv)

    faq = read_jsonl(args.golden / "faq.jsonl")
    oos = read_jsonl(args.golden / "oos.jsonl")
    if not faq or not oos:
        print(f"need faq.jsonl and oos.jsonl in {args.golden}", file=sys.stderr)
        return 2
    knowledge = build_knowledge_base(args.knowledge)
    model, search = dense_search(knowledge) if args.dense else (LEXICAL, None)
    report = {"model": model, **calibrate(knowledge, faq, oos, load_intent_model(args.model_dir), search)}
    print(json.dumps(report, indent=2))
    if report["t_ret"] is None:
        print("recall target not reachable: improve the knowledge, nothing written", file=sys.stderr)
        return 1

    path = args.knowledge / THRESHOLDS_FILE
    data = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    data.setdefault("t_oos", DEFAULT_T_OOS)
    data.setdefault("models", {})[model] = {
        "t_ret": report["t_ret"],
        "knowledge_version": report["knowledge_version"],
    }
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
