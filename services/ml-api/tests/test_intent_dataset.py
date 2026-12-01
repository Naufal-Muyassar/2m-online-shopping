"""Leakage and shape checks on data-science/datasets/intent_v1.csv."""

import csv
import hashlib
from collections import Counter
from pathlib import Path

import pytest

from app.preprocess import normalize

DATASET = Path(__file__).resolve().parents[3] / "data-science" / "datasets" / "intent_v1.csv"
CLASSES = {"cek_pesanan", "tanya_ongkir", "tanya_produk", "info_umum", "komplain", "di_luar_konteks"}
FROZEN_TEST_SHA256 = "0e4d5ad732fa73945d00db4bf5f4e5dc393d98eee9667d1d49c1e00ff52e22dd"
# Character-trigram Jaccard between a train and a test sentence at or above this counts as a near duplicate.
NEAR_DUPLICATE = 0.8


@pytest.fixture(scope="module")
def rows():
    with DATASET.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def split_of(rows, name):
    return [r for r in rows if r["split"] == name]


def trigrams(text):
    padded = f"  {text}  "
    return {padded[i : i + 3] for i in range(len(padded) - 2)}


def test_classes_and_minimum_rows(rows):
    counts = Counter(r["intent"] for r in rows)
    assert set(counts) == CLASSES
    assert min(counts.values()) >= 40
    assert {r["split"] for r in rows} == {"train", "test_beku"}


def test_frozen_test_split_is_unchanged(rows):
    lines = sorted(f"{r['intent_id']}\t{r['text']}\t{r['intent']}" for r in split_of(rows, "test_beku"))
    assert hashlib.sha256("\n".join(lines).encode()).hexdigest() == FROZEN_TEST_SHA256


def test_no_group_in_both_splits(rows):
    train = {r["group_id"] for r in split_of(rows, "train")}
    test = {r["group_id"] for r in split_of(rows, "test_beku")}
    assert not train & test


def test_no_sentence_in_both_splits_after_preprocessing(rows):
    train = {normalize(r["text"]) for r in split_of(rows, "train")}
    test = {normalize(r["text"]) for r in split_of(rows, "test_beku")}
    assert not train & test


def test_no_near_duplicate_across_splits(rows):
    train = [(r["intent_id"], trigrams(normalize(r["text"]))) for r in split_of(rows, "train")]
    pairs = []
    for r in split_of(rows, "test_beku"):
        grams = trigrams(normalize(r["text"]))
        for other_id, other in train:
            score = len(grams & other) / len(grams | other)
            if score >= NEAR_DUPLICATE:
                pairs.append((other_id, r["intent_id"], round(score, 2)))
    assert not pairs
