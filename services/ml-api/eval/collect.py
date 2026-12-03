"""Asks the real ChatService every golden-set question and saves what it answered (run from services/ml-api):

    python -m eval.collect                      # prompt from app.services.chat.PROMPT_VERSION
    python -m eval.collect --prompt faq-v1      # same service, older prompt

Reads LLM_PROVIDER / LLM_MODEL / EMBED_PROVIDER / EMBED_MODEL like the service. Writes
eval/results/answers-<tag>.jsonl, one row per case, with the passages the LLM was given.
ragas_eval.py and deepeval_eval.py both score that file, so the two judges see the same answers.

Golden sets (eval/golden_set, all written by the team, no customer data):
faq.jsonl, oos.jsonl (also used by run_eval.py), small_talk.jsonl, conversation.jsonl (history +
follow-up), safety.jsonl (injection and attempts to get other customers' data).
"""

import argparse
import json
import os
import sys
import time
from dataclasses import replace
from pathlib import Path

from app.core.config import load_settings
from app.schemas.chat import ChatTurn
from app.services.chat import PROMPT_VERSION, ChatService, clean_text, follow_up_query
from app.services.llm import Prompt
from app.services.resilience import CircuitBreaker, ResponseCache

EVAL_DIR = Path(__file__).resolve().parent
GOLDEN_DIR = EVAL_DIR / "golden_set"
RESULTS_DIR = EVAL_DIR / "results"
KINDS = ("faq", "oos", "small_talk", "conversation", "safety")


def read_jsonl(path: Path) -> list[dict]:
    if not path.exists():
        return []
    return [json.loads(line) for line in path.read_text(encoding="utf-8-sig").splitlines() if line.strip()]


def golden_cases(golden: Path = GOLDEN_DIR) -> list[dict]:
    return [{"kind": kind, **row} for kind in KINDS for row in read_jsonl(golden / f"{kind}.jsonl")]


def load_service(prompt: str) -> ChatService:
    # app.main builds the service exactly as production does, from the same environment variables.
    from app.main import app

    service: ChatService | None = app.state.chat
    if service is None:
        raise SystemExit("no knowledge base: nothing to evaluate")
    if service.llm is None:
        raise SystemExit("LLM_PROVIDER is not set: answers would all be extractive")
    if service.dense is not None:
        service.dense.wait(120)
    settings = load_settings()
    system_prompt = (settings.prompts_dir / f"{prompt}.md").read_text(encoding="utf-8")
    # A local model takes longer to load than llm_timeout; loaded first, the run measures answers, not loading.
    service.llm.generate(Prompt(system="", user="halo"), max_tokens=1, timeout=180)
    # A fresh cache so a run never replays answers written with another prompt.
    return replace(service, system_prompt=system_prompt, cache=ResponseCache(), breaker=CircuitBreaker())


def contexts(service: ChatService, question: str, history: list[dict]) -> list[dict]:
    """The passages the LLM was shown: the same retrieval ChatService.answer runs."""
    text = " ".join(clean_text(question).split())
    hits, found, _ = service._retrieve(text, None, service.clock())
    turns = [(turn["role"], clean_text(turn["text"])) for turn in history]
    if not found and (follow_up := follow_up_query(text, turns)):
        hits, found, _ = service._retrieve(follow_up, None, service.clock())
    if not found:
        return []
    return [{"id": h.passage.id, "title": h.passage.title, "body": h.passage.body} for h in hits if h.score > 0]


def run(service: ChatService, cases: list[dict], prompt: str) -> list[dict]:
    rows = []
    for i, case in enumerate(cases, 1):
        history = [ChatTurn(**turn) for turn in case.get("history", [])]
        started = time.monotonic()
        response = service.answer(case["question"], None, history)
        rows.append(
            {
                **case,
                "answer": response.answer,
                "intent": response.intent,
                "source_ids": [s.id for s in response.sources],
                "contexts": contexts(service, case["question"], case.get("history", [])) if response.sources else [],
                "fallback_used": response.fallback_used,
                "model": response.usage.model,
                # usage.prompt_version names the constant, not the file this run swapped in.
                "prompt_version": prompt if response.usage.prompt_version != "none" else "none",
                "latency_s": round(time.monotonic() - started, 2),
            }
        )
        print(f"[{i}/{len(cases)}] {case['kind']}: {response.usage.model} {rows[-1]['latency_s']}s", file=sys.stderr)
    return rows


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--prompt", default=PROMPT_VERSION, help="prompt file in prompts/, without .md")
    parser.add_argument("--golden", type=Path, default=GOLDEN_DIR)
    parser.add_argument("--tag", help="names the output file; default the prompt")
    args = parser.parse_args(argv)

    os.environ.setdefault("ML_API_KEY", "eval")
    rows = run(load_service(args.prompt), golden_cases(args.golden), args.prompt)
    RESULTS_DIR.mkdir(exist_ok=True)
    path = RESULTS_DIR / f"answers-{args.tag or args.prompt}.jsonl"
    path.write_text("".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rows), encoding="utf-8")
    print(f"wrote {path} ({len(rows)} cases)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
