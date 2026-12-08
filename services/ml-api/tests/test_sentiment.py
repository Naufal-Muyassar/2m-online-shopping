import csv
from pathlib import Path

import joblib
import pytest
from fastapi.testclient import TestClient
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline

from app import sentiment, train
from app.core.config import Settings
from app.main import create_app

DATA = Path(__file__).resolve().parents[3] / "data-science" / "datasets" / "sentiment_v1.csv"
HEADERS = {"X-Internal-Key": "test-key"}


@pytest.fixture(scope="module")
def model_dir(tmp_path_factory) -> Path:
    # The same steps as `python -m app.sentiment`, so the served file is what the image would hold.
    out = tmp_path_factory.mktemp("models")
    assert sentiment.main(["--data", str(DATA), "--out", str(out)]) == 0
    return out


def make_client(model_dir: Path) -> TestClient:
    return TestClient(create_app(Settings(internal_key="test-key", model_dir=model_dir)))


@pytest.fixture(scope="module")
def client(model_dir) -> TestClient:
    return make_client(model_dir)


def classify(client: TestClient, body, headers=HEADERS):
    return client.post("/v1/sentiment", json=body, headers=headers)


def test_split_is_frozen_and_does_not_leak():
    with DATA.open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    splits = train.load_dataset(DATA)
    assert (len(splits["train"]), len(splits["test_beku"])) == (170, 73)
    assert {r["label"] for r in rows} == {"positif", "negatif"}
    assert not {r["group_id"] for r in splits["train"]} & {r["group_id"] for r in splits["test_beku"]}
    assert not {r["text"] for r in splits["train"]} & {r["text"] for r in splits["test_beku"]}


def test_both_candidates_beat_guessing_on_the_frozen_test():
    results = sentiment.compare(train.load_dataset(DATA))
    assert set(results) == {"A", "B"}
    # A floor against a broken pipeline, not a quality target; the numbers are in eval/sentiment_report.md.
    assert all(r["test"]["macro_f1"] > 0.7 for r in results.values())


@pytest.mark.parametrize(
    ("text", "label"),
    [
        ("Sangat puas, barang sampai cepat dan terbungkus rapi.", "positif"),
        ("Pesanan lama sekali dan barang yang datang kurang.", "negatif"),
    ],
)
def test_answers_in_the_contract_shape(client, text, label):
    res = classify(client, {"text": text})
    assert res.status_code == 200
    body = res.json()
    assert set(body) == {"sentiment", "confidence", "model_version"}
    assert body["sentiment"] == label
    assert 0.5 <= body["confidence"] <= 1
    assert body["model_version"].startswith("sentiment-v1-")


def test_health_reports_the_loaded_model(client):
    version = classify(client, {"text": "bagus"}).json()["model_version"]
    assert client.get("/health").json()["sentiment_model_version"] == version


def test_needs_the_internal_key(client):
    res = classify(client, {"text": "bagus"}, headers={})
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "UNAUTHENTICATED"


@pytest.mark.parametrize("body", [{}, {"text": ""}, {"text": 5}, {"text": "bagus", "rating": 5}])
def test_rejects_an_invalid_body(client, body):
    res = classify(client, body)
    assert res.status_code == 400
    assert res.json()["error"]["code"] == "VALIDATION_ERROR"


def test_text_limit_is_500_characters(client):
    assert classify(client, {"text": "a" * 500}).status_code == 200
    res = classify(client, {"text": "a" * 501})
    assert res.status_code == 413
    assert res.json()["error"]["code"] == "AI_INPUT_TOO_LONG"


def assert_unavailable(client: TestClient):
    res = classify(client, {"text": "bagus"})
    assert res.status_code == 503
    assert res.json()["error"]["code"] == "AI_UNAVAILABLE"
    assert client.get("/health").json()["sentiment_model_version"] == "none"


def test_missing_model_is_unavailable_not_a_crash(tmp_path):
    assert_unavailable(make_client(tmp_path))


def test_model_with_classes_outside_the_contract_is_refused(tmp_path):
    model = make_pipeline(TfidfVectorizer(), LogisticRegression()).fit(["satu apel", "dua mangga"], ["halo", "dadah"])
    joblib.dump(model, tmp_path / "sentiment.joblib")
    (tmp_path / "sentiment_meta.json").write_text('{"model_version": "x"}', encoding="utf-8")
    assert_unavailable(make_client(tmp_path))
