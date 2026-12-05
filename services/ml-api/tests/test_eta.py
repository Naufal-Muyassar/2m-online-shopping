import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import eta
from app.core.config import Settings
from app.main import create_app

DATA = (
    Path(__file__).resolve().parents[3]
    / "data-science"
    / "wrangling_dan_analisis"
    / "data"
    / "model"
    / "dataset_model_order.csv"
)
HEADERS = {"X-Internal-Key": "test-key"}
BODY = {"distance_km": 2.75, "weight_kg": 7.6, "item_count": 6, "hour": 9.5, "dow": 2, "motor_cluster": "B"}


@pytest.fixture(scope="module")
def model_dir(tmp_path_factory) -> Path:
    # The same step as `python -m app.eta` in the Dockerfile.
    out = tmp_path_factory.mktemp("models")
    eta.train_and_save(DATA, out)
    return out


@pytest.fixture(scope="module")
def client(model_dir) -> TestClient:
    return TestClient(create_app(Settings(internal_key="test-key", model_dir=model_dir)))


def predict(client: TestClient, body, headers=HEADERS):
    return client.post("/v1/predict/eta", json=body, headers=headers)


def test_reproduces_the_ds_model_on_the_frozen_test(model_dir):
    # data-science/eta_pp6/model_eta_meta.json: Ridge alpha=100, MAE 2.905, RMSE 4.224, R2 0.726.
    assert eta.load_eta_model(model_dir) is not None
    test = json.loads((model_dir / eta.META_FILE).read_text(encoding="utf-8"))["test"]
    assert test["mae"] == pytest.approx(2.905, abs=0.001)
    assert test["rmse"] == pytest.approx(4.224, abs=0.001)
    assert test["r2"] == pytest.approx(0.726, abs=0.001)


def test_answers_in_the_contract_shape(client):
    res = predict(client, BODY)
    assert res.status_code == 200
    body = res.json()
    assert set(body) == {"eta_minutes", "eta_range_minutes", "weight_imputed", "model_version"}
    assert body["model_version"].startswith("eta-v1-ridge-")
    low, high = body["eta_range_minutes"]
    assert 1 <= low <= body["eta_minutes"] <= high
    assert body["weight_imputed"] is False
    # The DS example for the same order predicts 14.9 minutes (rounded up here).
    assert body["eta_minutes"] == 15


def test_imputes_an_unknown_weight(client):
    body = predict(client, {**BODY, "weight_kg": None}).json()
    assert body["weight_imputed"] is True
    assert body["eta_minutes"] >= 1


def test_longer_routes_take_longer(client):
    near = predict(client, {**BODY, "distance_km": 1}).json()["eta_minutes"]
    far = predict(client, {**BODY, "distance_km": 8}).json()["eta_minutes"]
    assert far > near


def test_unknown_cluster_and_sunday_still_predict(client):
    res = predict(client, {**BODY, "motor_cluster": None, "dow": 6})
    assert res.status_code == 200


@pytest.mark.parametrize(
    "change",
    [
        {"distance_km": 0},
        {"distance_km": 150},
        {"item_count": 0},
        {"hour": 24},
        {"dow": 7},
        {"motor_cluster": "C"},
        {"branch_id": "C03"},
    ],
)
def test_rejects_input_outside_the_contract(client, change):
    res = predict(client, {**BODY, **change})
    assert res.status_code == 400
    assert res.json()["error"]["code"] == "VALIDATION_ERROR"


def test_needs_the_internal_key(client):
    assert predict(client, BODY, headers={}).status_code == 401


def test_without_a_model_it_is_unavailable(tmp_path):
    client = TestClient(create_app(Settings(internal_key="test-key", model_dir=tmp_path)))
    res = predict(client, BODY)
    assert res.status_code == 503
    assert res.json()["error"]["code"] == "AI_UNAVAILABLE"


def test_the_cli_writes_a_model_the_server_can_load(tmp_path):
    # The Dockerfile trains with `python -m app.eta`; a model pickled from __main__ would not load in the server.
    import subprocess
    import sys

    root = Path(__file__).resolve().parents[1]
    subprocess.run(
        [sys.executable, "-m", "app.eta", "--data", str(DATA), "--out", str(tmp_path)], cwd=root, check=True
    )
    assert eta.load_eta_model(tmp_path) is not None
