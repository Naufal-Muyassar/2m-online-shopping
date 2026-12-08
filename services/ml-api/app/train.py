"""Train and compare the intent classifiers, then save the chosen one.

Candidates share one split and one preprocessing (app.preprocess.normalize):
  A  character n-gram TF-IDF + logistic regression
  B  word n-gram TF-IDF + linear SVM
  C  text embedding + logistic regression (optional, needs a local Ollama)

The model is chosen by cross-validation on the train split only, grouped by group_id.
test_beku is scored once, for reporting. Only A and B can be chosen: C depends on an
embedding server that the deployed service does not have.

Run from services/ml-api:
    python -m app.train
    python -m app.train --embed-model nomic-embed-text --report eval/intent_report.md
"""

import argparse
import csv
import hashlib
import json
import sys
import urllib.request
from pathlib import Path

import joblib
import numpy as np
import sklearn
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_recall_fscore_support
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import Pipeline, make_pipeline
from sklearn.svm import LinearSVC

from app.preprocess import normalize

SEED = 42
FOLDS = 5
# A cross-validation lead smaller than this is noise at this dataset size; the earlier
# candidate wins, and A gives probabilities (needed for `confidence`) without calibration.
TIE_MARGIN = 0.01

NAMES = {
    "A": "TF-IDF karakter (2-5) + Logistic Regression",
    "B": "TF-IDF kata (1-2) + LinearSVC",
    "C": "Embedding + Logistic Regression",
}
DEPLOYABLE = ("A", "B")
# `pnpm --filter api eval:routing` appends its section from this line on; retraining keeps it.
ROUTING_MARKER = "<!-- routing-eval -->"


def build(key: str) -> Pipeline:
    if key == "A":
        return make_pipeline(
            TfidfVectorizer(preprocessor=normalize, analyzer="char_wb", ngram_range=(2, 5), sublinear_tf=True),
            LogisticRegression(max_iter=2000, random_state=SEED),
        )
    if key == "B":
        return make_pipeline(
            TfidfVectorizer(preprocessor=normalize, ngram_range=(1, 2), sublinear_tf=True),
            LinearSVC(random_state=SEED),
        )
    raise ValueError(key)


def load_dataset(path: Path) -> dict[str, list[dict]]:
    with path.open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    return {name: [r for r in rows if r["split"] == name] for name in ("train", "test_beku")}


def dataset_hash(path: Path) -> str:
    # Line endings are normalised so a Windows checkout gives the same version as Linux.
    return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def cross_validate(estimator, x, y, groups) -> tuple[float, float]:
    """Mean and standard deviation of macro-F1 over grouped folds of the train split."""
    x, y = np.asarray(x), np.asarray(y)
    folds = StratifiedGroupKFold(n_splits=FOLDS, shuffle=True, random_state=SEED)
    scores = []
    for fit_idx, val_idx in folds.split(x, y, groups):
        estimator.fit(x[fit_idx], y[fit_idx])
        scores.append(f1_score(y[val_idx], estimator.predict(x[val_idx]), average="macro"))
    return float(np.mean(scores)), float(np.std(scores))


def score(y_true, y_pred, classes: list[str]) -> dict:
    precision, recall, f1, support = precision_recall_fscore_support(
        y_true, y_pred, labels=classes, zero_division=0
    )
    return {
        "macro_f1": float(f1.mean()),
        "accuracy": float(accuracy_score(y_true, y_pred)),
        "per_class": {
            c: {"precision": float(p), "recall": float(r), "f1": float(f), "support": int(s)}
            for c, p, r, f, s in zip(classes, precision, recall, f1, support)
        },
        "confusion": confusion_matrix(y_true, y_pred, labels=classes).tolist(),
    }


def ollama_embed(texts: list[str], model: str, url: str) -> np.ndarray:
    # nomic-embed-text is trained with a task prefix.
    prefix = "classification: " if model.startswith("nomic") else ""
    body = json.dumps({"model": model, "input": [prefix + normalize(t) for t in texts]}).encode()
    request = urllib.request.Request(f"{url}/api/embed", data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=300) as response:
        return np.asarray(json.load(response)["embeddings"], dtype=float)


def compare(splits: dict, embed_model: str | None = None, ollama_url: str = "") -> dict[str, dict]:
    train, test = splits["train"], splits["test_beku"]
    y_train = [r["intent"] for r in train]
    y_test = [r["intent"] for r in test]
    groups = [r["group_id"] for r in train]
    classes = sorted(set(y_train))
    inputs = {key: ([r["text"] for r in train], [r["text"] for r in test], build(key)) for key in DEPLOYABLE}
    if embed_model:
        inputs["C"] = (
            ollama_embed([r["text"] for r in train], embed_model, ollama_url),
            ollama_embed([r["text"] for r in test], embed_model, ollama_url),
            LogisticRegression(max_iter=2000, random_state=SEED),
        )

    results = {}
    for key, (x_train, x_test, estimator) in inputs.items():
        cv_mean, cv_std = cross_validate(estimator, x_train, y_train, groups)
        estimator.fit(x_train, y_train)
        results[key] = {
            "name": NAMES[key] + (f" ({embed_model})" if key == "C" else ""),
            "cv_macro_f1": cv_mean,
            "cv_std": cv_std,
            "test": score(y_test, estimator.predict(x_test), classes),
            "estimator": estimator,
        }
    return results


def choose(results: dict[str, dict]) -> str:
    """Uses cross-validation scores only. test_beku must not influence the choice."""
    best = max(results[k]["cv_macro_f1"] for k in DEPLOYABLE)
    return next(k for k in DEPLOYABLE if results[k]["cv_macro_f1"] >= best - TIE_MARGIN)


def save(results: dict, chosen: str, data_sha: str, out: Path) -> dict:
    estimator = results[chosen]["estimator"]
    if not hasattr(estimator, "predict_proba"):
        raise SystemExit(f"model {chosen} has no probabilities; calibrate it before serving")
    meta = {
        "model_version": f"intent-v1-{chosen.lower()}-{data_sha[:8]}",
        "candidate": chosen,
        "name": results[chosen]["name"],
        "classes": [str(c) for c in estimator.classes_],
        "dataset_sha256": data_sha,
        "sklearn_version": sklearn.__version__,
        "cv_macro_f1": results[chosen]["cv_macro_f1"],
        "test_macro_f1": results[chosen]["test"]["macro_f1"],
        "test_accuracy": results[chosen]["test"]["accuracy"],
    }
    out.mkdir(parents=True, exist_ok=True)
    joblib.dump(estimator, out / "intent.joblib")
    (out / "intent_meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    return meta


def report(results: dict, chosen: str, splits: dict, data_sha: str) -> str:
    classes = list(results[chosen]["test"]["per_class"])
    lines = [
        "# Laporan model intent",
        "",
        "Dibuat oleh `python -m app.train --report`; jangan diubah dengan tangan.",
        "",
        f"- Data: `intent_v1.csv` (SHA-256 `{data_sha[:16]}…`), {len(splits['train'])} baris train, "
        f"{len(splits['test_beku'])} baris `test_beku`",
        f"- scikit-learn {sklearn.__version__}, seed {SEED}",
        f"- CV: {FOLDS} lipatan pada train, dikelompokkan per `group_id`",
        f"- Model terpilih: **{chosen}** ({results[chosen]['name']})",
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
        lines += ["| | " + " | ".join(f"`{c}`" for c in classes) + " |", "|---" * (len(classes) + 1) + "|"]
        lines += [f"| `{c}` | " + " | ".join(map(str, row)) + " |" for c, row in zip(classes, r["test"]["confusion"])]
    return "\n".join(lines) + "\n"


def write_report(path: Path, text: str) -> None:
    old = path.read_text(encoding="utf-8") if path.exists() else ""
    _, marker, routing = old.partition(ROUTING_MARKER)
    if marker:
        text += f"\n{marker}{routing}"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="\n")


def main(argv: list[str] | None = None) -> int:
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data", type=Path, help="default: data-science/datasets/intent_v1.csv in the repo")
    parser.add_argument("--out", type=Path, default=root / "models")
    parser.add_argument("--report", type=Path, help="also write the comparison as Markdown")
    parser.add_argument("--embed-model", help="Ollama embedding model; adds candidate C")
    parser.add_argument("--ollama-url", default="http://127.0.0.1:11434")
    args = parser.parse_args(argv)
    data = args.data or root.parents[1] / "data-science" / "datasets" / "intent_v1.csv"

    splits = load_dataset(data)
    data_sha = dataset_hash(data)
    results = compare(splits, args.embed_model, args.ollama_url)
    chosen = choose(results)
    for key, r in results.items():
        print(
            f"{key} cv={r['cv_macro_f1']:.3f}±{r['cv_std']:.3f} "
            f"test_f1={r['test']['macro_f1']:.3f} test_acc={r['test']['accuracy']:.3f}  {r['name']}"
        )
    meta = save(results, chosen, data_sha, args.out)
    print(f"saved {meta['model_version']} to {args.out}")
    if args.report:
        write_report(args.report, report(results, chosen, splits, data_sha))
        print(f"report: {args.report}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
