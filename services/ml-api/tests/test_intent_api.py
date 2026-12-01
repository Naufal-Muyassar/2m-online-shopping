from pathlib import Path

import joblib
import pytest
from fastapi.testclient import TestClient
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline

from app import train
from app.core.config import Settings
from app.main import create_app

DATA = Path(__file__).resolve().parents[3] / "data-science" / "datasets" / "intent_v1.csv"
HEADERS = {"X-Internal-Key": "test-key"}


@pytest.fixture(scope="module")
def model_dir(tmp_path_factory) -> Path:
    # The same steps as `python -m app.train`, so the served file is what the image would hold.
    out = tmp_path_factory.mktemp("models")
    results = train.compare(train.load_dataset(DATA))
    train.save(results, train.choose(results), train.dataset_hash(DATA), out)
    return out


def make_client(model_dir: Path) -> TestClient:
    return TestClient(create_app(Settings(internal_key="test-key", model_dir=model_dir)))


@pytest.fixture(scope="module")
def client(model_dir) -> TestClient:
    return make_client(model_dir)


def classify(client: TestClient, body, headers=HEADERS):
    return client.post("/v1/intent", json=body, headers=headers)


def test_answers_in_the_contract_shape(client):
    res = classify(client, {"text": "pesanan saya udah sampai mana ya"})
    assert res.status_code == 200
    body = res.json()
    assert set(body) == {"intent", "confidence", "alternatives", "model_version"}
    assert body["intent"] == "cek_pesanan"
    assert body["model_version"].startswith("intent-v1-")
    ranked = [body["confidence"]] + [a["confidence"] for a in body["alternatives"]]
    assert ranked == sorted(ranked, reverse=True)
    assert all(0 <= c <= 1 for c in ranked)
    assert len(body["alternatives"]) == 2
    assert body["intent"] not in [a["intent"] for a in body["alternatives"]]


def test_health_reports_the_loaded_model(client):
    version = classify(client, {"text": "halo"}).json()["model_version"]
    assert client.get("/health").json()["model_version"] == version


def test_needs_the_internal_key(client):
    res = classify(client, {"text": "halo"}, headers={})
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "UNAUTHENTICATED"


@pytest.mark.parametrize("body", [{}, {"text": ""}, {"text": 5}, {"text": None}, {"text": "halo", "extra": 1}])
def test_rejects_an_invalid_body(client, body):
    res = classify(client, body)
    assert res.status_code == 400
    assert res.json()["error"]["code"] == "VALIDATION_ERROR"


def test_malformed_json_uses_the_envelope(client):
    res = client.post("/v1/intent", content=b"{", headers={**HEADERS, "Content-Type": "application/json"})
    assert res.status_code == 400
    assert res.json()["error"]["code"] == "VALIDATION_ERROR"


def test_text_limit_is_500_characters(client):
    assert classify(client, {"text": "a" * 500}).status_code == 200
    res = classify(client, {"text": "a" * 501})
    assert res.status_code == 413
    assert res.json()["error"]["code"] == "AI_INPUT_TOO_LONG"


def test_swagger_documents_the_route_and_the_key(client):
    schema = client.get("/openapi.json").json()
    assert schema["paths"]["/v1/intent"]["post"]["security"] == [{"APIKeyHeader": []}]


def assert_unavailable(client: TestClient):
    res = classify(client, {"text": "halo"})
    assert res.status_code == 503
    assert res.json()["error"]["code"] == "AI_UNAVAILABLE"
    assert client.get("/health").json()["model_version"] == "none"


def test_missing_model_is_unavailable_not_a_crash(tmp_path):
    assert_unavailable(make_client(tmp_path))


def test_corrupt_model_is_unavailable(tmp_path):
    (tmp_path / "intent_meta.json").write_text('{"model_version": "x"}', encoding="utf-8")
    (tmp_path / "intent.joblib").write_bytes(b"not a model")
    assert_unavailable(make_client(tmp_path))


def test_model_with_classes_outside_the_contract_is_refused(tmp_path):
    model = make_pipeline(TfidfVectorizer(), LogisticRegression()).fit(["satu apel", "dua mangga"], ["halo", "dadah"])
    joblib.dump(model, tmp_path / "intent.joblib")
    (tmp_path / "intent_meta.json").write_text('{"model_version": "x"}', encoding="utf-8")
    assert_unavailable(make_client(tmp_path))
