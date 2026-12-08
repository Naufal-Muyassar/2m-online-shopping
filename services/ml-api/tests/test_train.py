"""Training run on the real dataset: choice rule, saved artifact, and a quality floor."""

import json
from pathlib import Path

import joblib
import pytest

from app import train

DATASET = Path(__file__).resolve().parents[3] / "data-science" / "datasets" / "intent_v1.csv"


@pytest.fixture(scope="module")
def splits():
    return train.load_dataset(DATASET)


@pytest.fixture(scope="module")
def results(splits):
    return train.compare(splits)


def fake(cv_a, cv_b, cv_c=0.0):
    return {key: {"cv_macro_f1": value} for key, value in (("A", cv_a), ("B", cv_b), ("C", cv_c))}


def test_choice_uses_cross_validation_and_prefers_the_earlier_one_on_a_tie():
    assert train.choose(fake(0.80, 0.805)) == "A"
    assert train.choose(fake(0.70, 0.80)) == "B"
    assert train.choose(fake(0.80, 0.79, cv_c=0.99)) == "A"  # C cannot be deployed


def test_both_candidates_are_scored_on_the_same_test_rows(splits, results):
    for result in results.values():
        assert sum(sum(row) for row in result["test"]["confusion"]) == len(splits["test_beku"])
        assert len(result["test"]["per_class"]) == 6


def test_saved_model_loads_and_gives_probabilities(results, tmp_path):
    meta = train.save(results, train.choose(results), train.dataset_hash(DATASET), tmp_path)
    model = joblib.load(tmp_path / "intent.joblib")
    assert json.loads((tmp_path / "intent_meta.json").read_text(encoding="utf-8")) == meta
    probabilities = model.predict_proba(["brp ongkir ke rumah sy"])[0]
    assert probabilities.sum() == pytest.approx(1.0)
    assert str(model.classes_[probabilities.argmax()]) == "tanya_ongkir"


def test_quality_floor(results):
    # The chosen model scored about 0.80 when this was written; a large drop means
    # preprocessing or data broke. A score near 1.0 on synthetic data suggests a leak.
    assert 0.70 <= results[train.choose(results)]["test"]["macro_f1"] <= 0.97


def test_report_rewrite_keeps_routing_section(tmp_path):
    path = tmp_path / "report.md"
    train.write_report(path, "old\n")
    path.write_text(f"old\n\n{train.ROUTING_MARKER}\nrouting numbers\n", encoding="utf-8")
    train.write_report(path, "new\n")
    assert path.read_text(encoding="utf-8") == f"new\n\n{train.ROUTING_MARKER}\nrouting numbers\n"
