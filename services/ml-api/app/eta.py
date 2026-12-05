"""Delivery ETA regression (WP-45): train, save, load and predict.

Reproduces the DS model in data-science/eta_pp6 (Ridge, alpha=100, the same features and the same
temporal split) so the image can train it at build time, like the intent model, instead of unpickling
a file that refers to the DS module `fitur_eta`. The frozen-test numbers it prints should match
data-science/eta_pp6/model_eta_meta.json.

    python -m app.eta --data ../../data-science/wrangling_dan_analisis/data/model/dataset_model_order.csv
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import logging
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import joblib
import numpy as np
from sklearn.base import BaseEstimator, TransformerMixin
from sklearn.compose import ColumnTransformer
from sklearn.linear_model import Ridge
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

logger = logging.getLogger("ml-api")

DEFAULT_MODEL_DIR = Path(__file__).resolve().parents[1] / "models"
MODEL_FILE = "eta.joblib"
META_FILE = "eta_meta.json"
ALPHA = 100.0
ETA_MIN = 1.0
# Raw input columns, in order. The names follow the DS dataset (data-science/data_dictionary.md).
RAW = ["cabang_id", "klaster_motor", "jarak_rute_km", "berat_total_kg", "jumlah_item", "jam", "hari_minggu"]
# The training data has no Sunday (the branches are closed), so day 6 encodes as all zeros, as in DS.
DAYS = list(range(6))
N_CONTINUOUS = 8


def _is_peak(hour: np.ndarray) -> np.ndarray:
    return (((hour >= 7) & (hour < 10)) | ((hour >= 15) & (hour < 18))).astype(float)


class EtaFeatures(BaseEstimator, TransformerMixin):
    """The DS feature step (TambahFitur plus one-hot encoding) as one numeric matrix.

    Output columns: 8 continuous features to be scaled, then day one-hot, peak-hour flag, motor cluster
    one-hot and branch one-hot, which pass through unscaled. Unknown categories (a null cluster, a
    branch the model never saw) encode as all zeros.
    """

    def fit(self, X: np.ndarray, y: Any = None) -> EtaFeatures:
        weight = X[:, 3].astype(float)
        self.median_weight_ = float(np.nanmedian(weight))
        self.clusters_ = sorted({str(v) for v in X[:, 1] if v})
        self.branches_ = sorted({str(v) for v in X[:, 0] if v})
        return self

    def transform(self, X: np.ndarray) -> np.ndarray:
        branch, cluster = X[:, 0], X[:, 1]
        distance = X[:, 2].astype(float)
        weight = X[:, 3].astype(float)
        weight = np.where(np.isnan(weight), self.median_weight_, weight)
        items = X[:, 4].astype(float)
        hour = X[:, 5].astype(float)
        day = X[:, 6].astype(float)
        continuous = np.column_stack(
            [
                distance,
                np.log1p(distance),
                weight,
                weight / np.clip(items, 1, None),
                items,
                hour,
                np.sin(2 * np.pi * hour / 24),
                np.cos(2 * np.pi * hour / 24),
            ]
        )
        days = np.column_stack([(day == d).astype(float) for d in DAYS])
        clusters = np.column_stack([(cluster == c).astype(float) for c in self.clusters_])
        branches = np.column_stack([(branch == b).astype(float) for b in self.branches_])
        return np.hstack([continuous, days, _is_peak(hour)[:, None], clusters, branches])


def build_pipeline(alpha: float = ALPHA) -> Pipeline:
    scale = ColumnTransformer(
        [("num", StandardScaler(), list(range(N_CONTINUOUS)))], remainder="passthrough"
    )
    return Pipeline([("fe", EtaFeatures()), ("pre", scale), ("model", Ridge(alpha=alpha))])


@dataclass
class EtaDataset:
    X_train: np.ndarray
    y_train: np.ndarray
    X_test: np.ndarray
    y_test: np.ndarray


def _row(r: dict[str, str]) -> list[Any]:
    weight = r["berat_total_kg"].strip()
    # A blank weight is imputed with the train median inside the pipeline, as at serve time.
    weight_value = float(weight) if weight else math.nan
    return [
        r["cabang_id"],
        r["klaster_motor"],
        float(r["jarak_rute_km"]),
        weight_value,
        float(r["jumlah_item"]),
        float(r["jam"]),
        float(r["hari_minggu"]),
    ]


def load_dataset(path: Path) -> EtaDataset:
    with path.open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    train = [r for r in rows if r["split"] == "train"]
    test = [r for r in rows if r["split"] == "test"]
    if not train or not test:
        raise ValueError(f"{path} needs rows with split=train and split=test")

    def to_xy(part: list[dict[str, str]]) -> tuple[np.ndarray, np.ndarray]:
        return np.array([_row(r) for r in part], dtype=object), np.array([float(r["target_eta_menit"]) for r in part])

    X_train, y_train = to_xy(train)
    X_test, y_test = to_xy(test)
    return EtaDataset(X_train, y_train, X_test, y_test)


def dataset_hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def evaluate(y: np.ndarray, pred: np.ndarray) -> dict[str, float]:
    err = pred - y
    return {
        "mae": float(np.mean(np.abs(err))),
        "rmse": float(np.sqrt(np.mean(err**2))),
        "r2": float(1 - np.sum(err**2) / np.sum((y - y.mean()) ** 2)),
    }


def train_and_save(data: Path, out: Path) -> dict[str, Any]:
    ds = load_dataset(data)
    pipeline = build_pipeline().fit(ds.X_train, ds.y_train)
    test = evaluate(ds.y_test, np.maximum(pipeline.predict(ds.X_test), ETA_MIN))
    baseline = evaluate(ds.y_test, np.full_like(ds.y_test, ds.y_train.mean()))
    sha = dataset_hash(data)
    meta = {
        "model_version": f"eta-v1-ridge-{sha[:8]}",
        "model": f"Ridge(alpha={ALPHA:g})",
        "target": "target_eta_menit (minutes from courier claim to DELIVERED)",
        "data": data.name,
        "data_sha256": sha,
        "data_source": "SINTETIS_SIMULASI",
        "n_train": int(len(ds.y_train)),
        "n_test": int(len(ds.y_test)),
        "median_weight_kg": pipeline.named_steps["fe"].median_weight_,
        "test": test,
        "baseline_mean": baseline,
    }
    out.mkdir(parents=True, exist_ok=True)
    joblib.dump(pipeline, out / MODEL_FILE)
    (out / META_FILE).write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    return meta


@dataclass(frozen=True)
class EtaPrediction:
    eta_minutes: int
    eta_range_minutes: tuple[int, int]
    weight_imputed: bool


@dataclass(frozen=True)
class EtaModel:
    estimator: Any
    version: str
    rmse: float

    def predict(
        self,
        *,
        distance_km: float,
        weight_kg: float | None,
        item_count: int,
        hour: float,
        dow: int,
        motor_cluster: str | None,
    ) -> EtaPrediction:
        imputed = weight_kg is None or weight_kg <= 0
        # No branch is sent (contract): an empty id encodes as an unseen branch.
        row = ["", motor_cluster or "", distance_km, math.nan if imputed else weight_kg, item_count, hour, dow]
        eta = max(float(self.estimator.predict(np.array([row], dtype=object))[0]), ETA_MIN)
        low = max(math.floor(eta - self.rmse), int(ETA_MIN))
        high = max(math.ceil(eta + self.rmse), low)
        return EtaPrediction(eta_minutes=math.ceil(eta), eta_range_minutes=(low, high), weight_imputed=imputed)


def load_eta_model(model_dir: Path) -> EtaModel | None:
    """None when there is no usable model: /v1/predict/eta then answers AI_UNAVAILABLE.

    joblib.load runs code from the file, so model_dir must only hold what this module wrote.
    """
    try:
        meta = json.loads((model_dir / META_FILE).read_text(encoding="utf-8"))
        estimator = joblib.load(model_dir / MODEL_FILE)
        return EtaModel(estimator=estimator, version=meta["model_version"], rmse=float(meta["test"]["rmse"]))
    except Exception:
        logger.exception("no usable ETA model in %s", model_dir)
        return None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data", type=Path, help="default: the DS dataset in the repo checkout")
    parser.add_argument("--out", type=Path, default=DEFAULT_MODEL_DIR)
    args = parser.parse_args(argv)
    if args.data is None:
        # Only in a repo checkout: the image (/srv/app) has no repo root, and always passes --data.
        root = Path(__file__).resolve().parents[3]
        args.data = root / "data-science" / "wrangling_dan_analisis" / "data" / "model" / "dataset_model_order.csv"
    # Under `python -m app.eta` this file is __main__, and pickle would record __main__.EtaFeatures, which the
    # server cannot import. Training through the imported module records app.eta.EtaFeatures instead.
    from app import eta as module

    meta = module.train_and_save(args.data, args.out)
    t, b = meta["test"], meta["baseline_mean"]
    print(f"saved {meta['model_version']} to {args.out}")
    print(f"frozen test: MAE {t['mae']:.3f}  RMSE {t['rmse']:.3f}  R2 {t['r2']:.3f}  (baseline MAE {b['mae']:.3f})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
