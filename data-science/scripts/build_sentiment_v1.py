"""Bangun sentiment_v1.csv (biner, split dibekukan) dari dataset ulasan DS.

Split 70/30 bertingkat per label, mengikuti panduan data-science/sentiment/README.md. Ulasan yang
kemiripan tokennya (Jaccard) >= 0,5 diberi group_id sama supaya tidak terpisah antara train dan
test_beku. Urutan acak berasal dari hash id, jadi hasilnya sama di semua mesin.

Jalankan dari root repo:  python data-science/scripts/build_sentiment_v1.py
Hanya library standar.
"""

import csv
import hashlib
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "sentiment" / "dataset_ulasan_clean_biner.csv"
DST = ROOT / "datasets" / "sentiment_v1.csv"

LABELS = ("positif", "negatif")
TEST_SHARE = 0.30
NEAR_DUPLICATE = 0.5
FIELDS = ["ulasan_id", "group_id", "text", "label", "source", "split"]


def tokens(text: str) -> set[str]:
    return set(re.sub(r"[^\w ]", " ", text.lower()).split())


def group_ids(rows: list[dict]) -> list[str]:
    """One id per cluster of near-identical reviews, named after its first member."""
    parent = list(range(len(rows)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    words = [tokens(r["teks_ulasan"]) for r in rows]
    for i in range(len(rows)):
        for j in range(i + 1, len(rows)):
            if len(words[i] & words[j]) / len(words[i] | words[j]) >= NEAR_DUPLICATE:
                parent[find(j)] = find(i)
    return [f"grp_{rows[find(i)]['ulasan_id']}" for i in range(len(rows))]


def main() -> int:
    with SRC.open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    groups = group_ids(rows)

    labels: dict[str, set[str]] = {}
    for row, group in zip(rows, groups):
        labels.setdefault(group, set()).add(row["sentimen"])
    if any(len(v) != 1 or not v <= set(LABELS) for v in labels.values()):
        print("a group mixes labels, or a label is not positif/negatif", file=sys.stderr)
        return 1

    test: set[str] = set()
    for label in LABELS:
        wanted = round(TEST_SHARE * sum(r["sentimen"] == label for r in rows))
        taken = 0
        for group in sorted((g for g, v in labels.items() if label in v), key=lambda g: hashlib.sha256(g.encode()).hexdigest()):
            size = groups.count(group)
            if taken + size <= wanted:
                test.add(group)
                taken += size

    out = [
        {
            "ulasan_id": r["ulasan_id"],
            "group_id": g,
            "text": r["teks_ulasan"],
            "label": r["sentimen"],
            "source": "synthetic",
            "split": "test_beku" if g in test else "train",
        }
        for r, g in zip(rows, groups)
    ]
    with DST.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(out)
    print(Counter((r["split"], r["label"]) for r in out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
