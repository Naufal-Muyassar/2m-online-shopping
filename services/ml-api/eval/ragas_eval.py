"""Scores collected answers with Ragas, judged by a local Ollama model (run from services/ml-api):

    python -m eval.ragas_eval                    # eval/results/answers-faq-v2.jsonl
    python -m eval.ragas_eval --run faq-v1

Per FAQ and follow-up case answered by the LLM:
- faithfulness: share of the answer's claims that the passages given to the LLM support.
- answer_relevancy: how well the answer addresses the question (questions generated back from the
  answer, compared by embedding).
For every FAQ and follow-up case, without an LLM: context precision and recall by passage id against
the golden passage_ids (a refusal counts as recall 0).

Writes eval/results/ragas-<prompt>.json. Eval-only dependencies: pip install -e ".[eval]".
"""

import argparse
import asyncio
import json
import math
import os
import sys
from pathlib import Path

os.environ.setdefault("RAGAS_DO_NOT_TRACK", "true")

from openai import AsyncOpenAI  # noqa: E402
from ragas.embeddings.base import embedding_factory  # noqa: E402
from ragas.llms.base import llm_factory  # noqa: E402
from ragas.metrics.collections import AnswerRelevancy, Faithfulness  # noqa: E402

from app.services.chat import PROMPT_VERSION  # noqa: E402
from eval.collect import RESULTS_DIR, read_jsonl  # noqa: E402

JUDGE_MODEL = os.environ.get("EVAL_JUDGE_MODEL", "qwen2.5:14b")
JUDGE_EMBED = os.environ.get("EVAL_JUDGE_EMBED", "bge-m3")
OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://localhost:11434")
PARALLEL = 2


def id_scores(row: dict) -> tuple[float, float]:
    """(precision, recall) of the passages shown to the LLM against the golden ones."""
    shown = [c["id"] for c in row["contexts"]]
    expected = set(row["passage_ids"])
    if not shown:
        return 0.0, 0.0
    return sum(i in expected for i in shown) / len(shown), len(expected & set(shown)) / len(expected)


def mean(values: list[float]) -> float | None:
    values = [v for v in values if not math.isnan(v)]
    return round(sum(values) / len(values), 3) if values else None


async def judge(rows: list[dict]) -> list[dict]:
    client = AsyncOpenAI(base_url=f"{OLLAMA_URL}/v1", api_key="ollama")
    llm = llm_factory(JUDGE_MODEL, provider="openai", client=client, temperature=0, max_tokens=1024)
    embeddings = embedding_factory("openai", model=JUDGE_EMBED, client=client)
    faithfulness = Faithfulness(llm=llm)
    relevancy = AnswerRelevancy(llm=llm, embeddings=embeddings)
    gate = asyncio.Semaphore(PARALLEL)

    async def one(row: dict) -> dict:
        precision, recall = id_scores(row)
        scores = {"question": row["question"], "kind": row["kind"], "context_precision": precision, "context_recall": recall}
        if row["model"] in ("extractive", "small_talk") or not row["contexts"]:
            return scores
        passages = [f"{c['title']}\n{c['body']}" for c in row["contexts"]]
        async with gate:
            for name, metric, kwargs in (
                ("faithfulness", faithfulness, {"retrieved_contexts": passages}),
                ("answer_relevancy", relevancy, {}),
            ):
                try:
                    result = await metric.ascore(user_input=row["question"], response=row["answer"], **kwargs)
                    scores[name] = float(result.value)
                except Exception as exc:  # a judge that returns bad JSON costs one score, not the run
                    print(f"{name} failed on {row['question'][:40]!r}: {type(exc).__name__}", file=sys.stderr)
                    scores[name] = float("nan")
        print(f"{row['kind']}: {row['question'][:50]}", file=sys.stderr)
        return scores

    return await asyncio.gather(*(one(row) for row in rows))


def summarize(scores: list[dict]) -> dict:
    keys = ("faithfulness", "answer_relevancy", "context_precision", "context_recall")
    return {
        key: mean([s[key] for s in scores if key in s]) for key in keys
    } | {"judged": sum("faithfulness" in s for s in scores), "cases": len(scores)}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--run", default=PROMPT_VERSION, help="the --tag given to eval.collect")
    args = parser.parse_args(argv)

    rows = [r for r in read_jsonl(RESULTS_DIR / f"answers-{args.run}.jsonl") if r["kind"] in ("faq", "conversation")]
    if not rows:
        print(f"run python -m eval.collect --tag {args.run} first", file=sys.stderr)
        return 2
    scores = asyncio.run(judge(rows))
    report = {"run": args.run, "judge": JUDGE_MODEL, "summary": summarize(scores), "cases": scores}
    path = RESULTS_DIR / f"ragas-{args.run}.json"
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=True), encoding="utf-8")
    print(json.dumps(report["summary"], indent=2))
    print(f"wrote {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
