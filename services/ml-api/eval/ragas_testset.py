"""Generates new FAQ test questions from knowledge/ with Ragas, for a person to review (run from services/ml-api):

    python -m eval.ragas_testset --size 30

faq.jsonl also chose the retrieval thresholds (run_eval.py), so scores on it are optimistic. These
questions are written by a model from the same passages, never seen during calibration, and serve as a
held-out check. Writes eval/golden_set/synthetic/faq.jsonl with {"question", "passage_ids",
"reference", "source": "synthetic", "reviewed": false}. Read every row, fix or delete it, and set
"reviewed" to true before trusting a score on it:

    python -m eval.collect --golden eval/golden_set/synthetic --tag synthetic
"""

import argparse
import json
import os
import random
import sys
from pathlib import Path

os.environ.setdefault("RAGAS_DO_NOT_TRACK", "true")

from langchain_core.documents import Document  # noqa: E402
from openai import OpenAI  # noqa: E402
from ragas.embeddings.base import embedding_factory  # noqa: E402
from ragas.llms.base import llm_factory  # noqa: E402
from ragas.testset import TestsetGenerator  # noqa: E402
from ragas.testset.persona import Persona  # noqa: E402
from ragas.testset.synthesizers.single_hop.specific import SingleHopSpecificQuerySynthesizer  # noqa: E402

from app.services.rag import DEFAULT_KNOWLEDGE_DIR, build_knowledge_base  # noqa: E402
from eval.collect import GOLDEN_DIR  # noqa: E402

JUDGE_MODEL = os.environ.get("EVAL_JUDGE_MODEL", "qwen2.5:14b")
JUDGE_EMBED = os.environ.get("EVAL_JUDGE_EMBED", "bge-m3")
OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://localhost:11434")

PERSONAS = [
    Persona(name="Ibu rumah tangga", role_description="Belanja sembako mingguan lewat ponsel, ingin tahu ongkir, jam antar, dan cara bayar."),
    Persona(name="Pelanggan baru", role_description="Baru pertama memakai aplikasi 2M, bertanya cara daftar, minimal belanja, dan pembayaran."),
    Persona(name="Pelanggan bermasalah", role_description="Pesanannya batal, telat, atau barangnya rusak; menanyakan refund, retur, dan status pesanan."),
]
STYLE = (
    "Tulis pertanyaan dalam Bahasa Indonesia santai dan pendek, seperti pelanggan toko sembako online 2M "
    "mengetik di chat ponsel (boleh singkatan atau salah ketik ringan). Jangan menyebut kata dokumen, teks, "
    "atau konteks. Jawaban rujukan juga dalam Bahasa Indonesia."
)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--size", type=int, default=30)
    parser.add_argument("--seed", type=int, default=0, help="order of the passages given to the generator")
    parser.add_argument("--out", type=Path, default=GOLDEN_DIR / "synthetic" / "faq.jsonl")
    args = parser.parse_args(argv)

    passages = build_knowledge_base(DEFAULT_KNOWLEDGE_DIR).passages
    by_text = {f"{p.title}\n{p.body}".strip(): p.id for p in passages}
    chunks = [Document(page_content=text, metadata={"passage_id": pid}) for text, pid in by_text.items()]
    # The generator takes chunks in order until it has enough; shuffled, every file gets a turn.
    random.Random(args.seed).shuffle(chunks)

    # A sync client on purpose: Ragas runs each transform in its own asyncio.run, and an async client
    # created in the first loop fails in the next one with "Event loop is closed".
    client = OpenAI(base_url=f"{OLLAMA_URL}/v1", api_key="ollama")
    llm = llm_factory(JUDGE_MODEL, provider="openai", client=client, temperature=0.7, max_tokens=1024)
    embeddings = embedding_factory("openai", model=JUDGE_EMBED, client=client)
    generator = TestsetGenerator(llm=llm, embedding_model=embeddings, persona_list=PERSONAS, llm_context=STYLE)
    testset = generator.generate_with_chunks(
        chunks,
        testset_size=args.size,
        query_distribution=[(SingleHopSpecificQuerySynthesizer(llm=llm, llm_context=STYLE), 1.0)],
        raise_exceptions=False,
    )

    rows = []
    for sample in testset.samples:
        sample = sample.eval_sample
        ids = sorted({by_text[c.strip()] for c in sample.reference_contexts or [] if c.strip() in by_text})
        if not ids or not sample.user_input:
            continue
        rows.append(
            {
                "question": sample.user_input,
                "passage_ids": ids,
                "reference": sample.reference,
                "source": "synthetic",
                "reviewed": False,
            }
        )
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
    print(f"wrote {args.out} ({len(rows)} of {len(testset.samples)} samples mapped to a passage)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
