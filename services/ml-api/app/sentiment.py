"""Review sentiment classifier (WP-52a): train, compare, save, load and predict.

Binary (positif / negatif). The data has only 7 neutral reviews, so "netral" is decided by the app
from the star rating, never by this model.

The candidates, preprocessing, cross-validation and selection rule are those of the intent model
(app.train), except that the linear SVM is calibrated: the response carries a confidence, and the
scores in the report must come from the very model that would be served. test_beku is scored once, for reporting, and never picks the model.

Run from services/ml-api:
    python -m app.sentiment
    python -m app.sentiment --report eval/sentiment_report.md
"""

import argparse
import json
import logging
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import joblib
import sklearn
from sklearn.calibration import CalibratedClassifierCV
from sklearn.pipeline import Pipeline, make_pipeline

from app import train

logger = logging.getLogger("ml-api")

DEFAULT_MODEL_DIR = Path(__file__).resolve().parents[1] / "models"
MODEL_FILE = "sentiment.joblib"
META_FILE = "sentiment_meta.json"
LABELS = ("negatif", "positif")

# Hand-written sentences unlike the training data (slang, negation, mixed feelings, sarcasm). They show
# in the report where the model fails; they are too few to be a metric and never pick the model.
PROBES = [
    ("mantap bgt, cepet nyampe", "positif"),
    ("parah, telurnya pecah semua", "negatif"),
    ("kurirnya tidak lambat sama sekali", "positif"),
    ("berasnya tidak bagus", "negatif"),
    ("barang oke tapi kurirnya lama banget", "negatif"),
    ("hebat ya, pesan pagi baru datang besoknya", "negatif"),
    ("recommended, bakal order lagi", "positif"),
    ("kecewa, minyaknya bocor", "negatif"),
]


NAMES = {"A": train.NAMES["A"], "B": train.NAMES["B"] + " (terkalibrasi, sigmoid)"}


def build(key: str) -> Pipeline:
    pipeline = train.build(key)
    if key == "B":
        vectorizer, svm = (step for _, step in pipeline.steps)
        return make_pipeline(vectorizer, CalibratedClassifierCV(svm, cv=train.FOLDS))
    return pipeline


def compare(splits: dict[str, list[dict]]) -> dict[str, dict]:
    fit, test = splits["train"], splits["test_beku"]
    x_fit, y_fit = [r["text"] for r in fit], [r["label"] for r in fit]
    x_test, y_test = [r["text"] for r in test], [r["label"] for r in test]
    groups = [r["group_id"] for r in fit]
    results = {}
    for key in train.DEPLOYABLE:
        estimator = build(key)
        cv_mean, cv_std = train.cross_validate(estimator, x_fit, y_fit, groups)
        estimator.fit(x_fit, y_fit)
        results[key] = {
            "name": NAMES[key],
            "cv_macro_f1": cv_mean,
            "cv_std": cv_std,
            "test": train.score(y_test, estimator.predict(x_test), list(LABELS)),
            "estimator": estimator,
        }
    return results


def save(results: dict, chosen: str, data_sha: str, out: Path) -> dict[str, Any]:
    estimator = results[chosen]["estimator"]
    meta = {
        "model_version": f"sentiment-v1-{chosen.lower()}-{data_sha[:8]}",
        "candidate": chosen,
        "name": results[chosen]["name"],
        "classes": [str(c) for c in estimator.classes_],
        "dataset_sha256": data_sha,
        "data_source": "synthetic",
        "sklearn_version": sklearn.__version__,
        "cv_macro_f1": results[chosen]["cv_macro_f1"],
        "test_macro_f1": results[chosen]["test"]["macro_f1"],
        "test_accuracy": results[chosen]["test"]["accuracy"],
    }
    out.mkdir(parents=True, exist_ok=True)
    joblib.dump(estimator, out / MODEL_FILE)
    (out / META_FILE).write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    return meta


def report(results: dict, chosen: str, splits: dict, data_sha: str) -> str:
    n_train, n_test = len(splits["train"]), len(splits["test_beku"])
    estimator = results[chosen]["estimator"]
    lines = [
        "# Laporan model sentimen",
        "",
        "Dibuat oleh `python -m app.sentiment --report`; jangan diubah dengan tangan.",
        "",
        f"- Data: `sentiment_v1.csv` (SHA-256 `{data_sha[:16]}…`), {n_train} baris train, "
        f"{n_test} baris `test_beku`, dua kelas",
        f"- scikit-learn {sklearn.__version__}, seed {train.SEED}",
        f"- CV: {train.FOLDS} lipatan pada train, dikelompokkan per `group_id`",
        f"- Model terpilih: **{chosen}** ({results[chosen]['name']}), dipilih dari CV saja; selisih di bawah "
        f"{train.TIE_MARGIN} dianggap seri dan kandidat yang lebih dulu menang",
        "",
        "| Kandidat | Model | CV macro-F1 (train) | Test macro-F1 | Test akurasi |",
        "|---|---|---|---|---|",
    ]
    lines += [
        f"| {k} | {r['name']} | {r['cv_macro_f1']:.3f} ± {r['cv_std']:.3f} | "
        f"{r['test']['macro_f1']:.3f} | {r['test']['accuracy']:.3f} |"
        for k, r in results.items()
    ]
    for key, r in results.items():
        lines += ["", f"## {key}: {r['name']}", "", "| Kelas | Presisi | Recall | F1 | Jumlah |", "|---|---|---|---|---|"]
        lines += [
            f"| `{c}` | {m['precision']:.3f} | {m['recall']:.3f} | {m['f1']:.3f} | {m['support']} |"
            for c, m in r["test"]["per_class"].items()
        ]
        lines += ["", "Matriks konfusi (baris = label asli, kolom = prediksi):", ""]
        lines += ["| | " + " | ".join(f"`{c}`" for c in LABELS) + " |", "|---" * (len(LABELS) + 1) + "|"]
        lines += [f"| `{c}` | " + " | ".join(map(str, row)) + " |" for c, row in zip(LABELS, r["test"]["confusion"])]

    predicted = estimator.predict([text for text, _ in PROBES])
    probabilities = estimator.predict_proba([text for text, _ in PROBES]).max(axis=1)
    correct = sum(str(p) == expected for p, (_, expected) in zip(predicted, PROBES))
    lines += [
        "",
        "## Contoh di luar pola data",
        "",
        f"Model terpilih pada {len(PROBES)} kalimat buatan tangan (slang, negasi, campuran, sindiran): "
        f"{correct} benar. Ini contoh, bukan metrik.",
        "",
        "| Kalimat | Seharusnya | Prediksi | Keyakinan |",
        "|---|---|---|---|",
    ]
    lines += [
        f"| {text} | {expected} | {guess} | {p:.2f} |"
        for (text, expected), guess, p in zip(PROBES, predicted, probabilities)
    ]
    lines += [
        "",
        "## Keterbatasan",
        "",
        "- **Data sintetis** buatan tim DS, bukan ulasan pelanggan; angka di atas hasil uji internal. "
        "Kalimatnya rapi dan berpola, jadi metrik test hampir pasti lebih tinggi daripada di lapangan.",
        "- **Label diturunkan dari rating** yang lebih dulu diselaraskan dengan penilaian manual atas teks "
        "(`data-science/sentiment/align_ulasan.py`), jadi rating dan label tidak independen.",
        f"- **Kecil:** 250 ulasan, 243 setelah 7 netral dibuang. Test hanya {n_test} baris, sehingga satu "
        f"kesalahan menggeser akurasi sekitar {100 / n_test:.1f} poin persentase.",
        "- **Pemilihan model rapuh:** selisih CV antar kandidat lebih kecil daripada simpangan antar lipatan.",
        "- **Bahasa sehari-hari:** slang, negasi, dan sindiran sering salah, kadang dengan keyakinan tinggi "
        "(tabel di atas). Rating pelanggan tetap sumber utama; sentimen hanya pelengkap.",
        "- **Biner:** model selalu menjawab positif atau negatif, juga untuk teks netral atau di luar topik. "
        "Netral ditentukan aplikasi dari rating.",
    ]
    return "\n".join(lines) + "\n"


@dataclass(frozen=True)
class SentimentModel:
    estimator: Any
    version: str

    def predict(self, text: str) -> tuple[str, float]:
        """Label and its probability. The saved pipeline runs app.preprocess.normalize itself."""
        probabilities = self.estimator.predict_proba([text])[0]
        best = int(probabilities.argmax())
        return str(self.estimator.classes_[best]), float(probabilities[best])


def load_sentiment_model(model_dir: Path) -> SentimentModel | None:
    """None when there is no usable model: /v1/sentiment then answers AI_UNAVAILABLE.

    joblib.load runs code from the file, so model_dir must only hold what this module wrote.
    """
    try:
        meta = json.loads((model_dir / META_FILE).read_text(encoding="utf-8"))
        estimator = joblib.load(model_dir / MODEL_FILE)
        classes = sorted(str(c) for c in estimator.classes_)
        if classes != list(LABELS):
            raise ValueError(f"classes outside the contract: {classes}")
        return SentimentModel(estimator=estimator, version=meta["model_version"])
    except Exception:
        logger.exception("no usable sentiment model in %s", model_dir)
        return None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data", type=Path, help="default: data-science/datasets/sentiment_v1.csv in the repo")
    parser.add_argument("--out", type=Path, default=DEFAULT_MODEL_DIR)
    parser.add_argument("--report", type=Path, help="also write the comparison as Markdown")
    args = parser.parse_args(argv)
    # Only in a repo checkout: the image has no repo root, and always passes --data.
    data = args.data or Path(__file__).resolve().parents[3] / "data-science" / "datasets" / "sentiment_v1.csv"

    splits = train.load_dataset(data)
    data_sha = train.dataset_hash(data)
    results = compare(splits)
    chosen = train.choose(results)
    for key, r in results.items():
        print(
            f"{key} cv={r['cv_macro_f1']:.3f}±{r['cv_std']:.3f} "
            f"test_f1={r['test']['macro_f1']:.3f} test_acc={r['test']['accuracy']:.3f}  {r['name']}"
        )
    meta = save(results, chosen, data_sha, args.out)
    print(f"saved {meta['model_version']} to {args.out}")
    if args.report:
        train.write_report(args.report, report(results, chosen, splits, data_sha))
        print(f"report: {args.report}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
