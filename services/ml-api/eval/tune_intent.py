"""Class balance, tuning and typo augmentation for the intent model (WP-42).

Every setting is compared on the train split only, with grouped cross-validation repeated over
three shuffles. The model in service (app.train, candidate A) and the best setting are then scored
once on test_beku. This script only reports: it does not change or save the served model, whose
router gates (apps/api/src/modules/ai-gateway/router.ts) were measured on its own confidences.

Run from services/ml-api (a few minutes):
    python -m eval.tune_intent --report eval/tuning_report.md
"""

import argparse
import random
import sys
from collections import Counter
from pathlib import Path

import numpy as np
from sklearn.base import BaseEstimator, ClassifierMixin
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import f1_score
from sklearn.model_selection import GridSearchCV, StratifiedGroupKFold
from sklearn.pipeline import make_pipeline, make_union

from app.preprocess import normalize
from app.train import FOLDS, SEED, dataset_hash, load_dataset, score

REPEATS = (SEED, 1, 2)
TYPO_RATE = 0.3
# Validation and test typos are drawn with another seed than the training copies.
NOISE_SEED = 7
KEY_ROWS = ("qwertyuiop", "asdfghjkl", "zxcvbnm")

GRID = {
    "char_ngrams": [(2, 4), (2, 5), (3, 5)],
    "words": [False, True],
    "C": [1.0, 3.0, 10.0],
    "class_weight": [None, "balanced"],
    "copies": [0, 2],
}


def _typo(word: str, rng: random.Random) -> str:
    i = rng.randrange(1, len(word) - 1)
    kind = rng.choice(("swap", "drop", "neighbour", "vowels"))
    if kind == "swap":
        return word[:i] + word[i + 1] + word[i] + word[i + 2 :]
    if kind == "drop":
        return word[:i] + word[i + 1 :]
    if kind == "neighbour":
        row = next((r for r in KEY_ROWS if word[i] in r), word[i])
        at = row.index(word[i])
        near = row[max(at - 1, 0) : at] + row[at + 1 : at + 2]
        return word[:i] + (rng.choice(near) if near else word[i]) + word[i + 1 :]
    # Chat shorthand: "pesanan" -> "psnn".
    return word[0] + "".join(c for c in word[1:-1] if c not in "aiueo") + word[-1]


def add_typos(text: str, rng: random.Random, rate: float = TYPO_RATE) -> str:
    """Misspells about `rate` of the longer words. Mask tokens such as [nomor] are left alone."""
    return " ".join(
        _typo(w, rng) if len(w) >= 4 and w.isalpha() and rng.random() < rate else w for w in normalize(text).split()
    )


class IntentModel(ClassifierMixin, BaseEstimator):
    """The defaults are the model in service. `copies` misspelled copies of each row are added in fit only."""

    def __init__(self, char_ngrams=(2, 5), words=False, C=1.0, class_weight=None, copies=0):
        self.char_ngrams = char_ngrams
        self.words = words
        self.C = C
        self.class_weight = class_weight
        self.copies = copies

    def fit(self, x, y):
        rng = random.Random(SEED)
        texts = [*x, *(add_typos(t, rng) for _ in range(self.copies) for t in x)]
        labels = [*y] * (self.copies + 1)
        features = TfidfVectorizer(
            preprocessor=normalize, analyzer="char_wb", ngram_range=self.char_ngrams, sublinear_tf=True
        )
        if self.words:
            features = make_union(
                features, TfidfVectorizer(preprocessor=normalize, ngram_range=(1, 2), sublinear_tf=True)
            )
        self.model_ = make_pipeline(
            features,
            LogisticRegression(C=self.C, class_weight=self.class_weight, max_iter=4000, random_state=SEED),
        ).fit(texts, labels)
        self.classes_ = self.model_.classes_
        return self

    def predict(self, x):
        return self.model_.predict(x)


def noisy(x) -> list[str]:
    rng = random.Random(NOISE_SEED)
    return [add_typos(t, rng) for t in x]


def typo_f1(estimator, x, y) -> float:
    return f1_score(y, estimator.predict(noisy(x)), average="macro")


def search(train: list[dict], grid: dict = GRID, repeats=REPEATS, jobs: int = -1) -> list[dict]:
    """One entry per setting, with the per-fold macro-F1 on clean and on misspelled validation rows."""
    x = np.array([r["text"] for r in train])
    y = np.array([r["intent"] for r in train])
    groups = [r["group_id"] for r in train]
    folds = [
        fold
        for seed in repeats
        for fold in StratifiedGroupKFold(n_splits=FOLDS, shuffle=True, random_state=seed).split(x, y, groups)
    ]
    found = GridSearchCV(
        IntentModel(), grid, cv=folds, scoring={"clean": "f1_macro", "typo": typo_f1}, refit=False, n_jobs=jobs
    ).fit(x, y)
    result = found.cv_results_
    return [
        {
            "params": params,
            **{s: np.array([result[f"split{k}_test_{s}"][i] for k in range(len(folds))]) for s in ("clean", "typo")},
        }
        for i, params in enumerate(result["params"])
    ]


def best_of(entries: list[dict]) -> dict:
    """Highest mean macro-F1 on clean validation rows."""
    return max(entries, key=lambda e: e["clean"].mean())


def evaluate(params: dict, splits: dict) -> dict:
    train, test = splits["train"], splits["test_beku"]
    model = IntentModel(**params).fit([r["text"] for r in train], [r["intent"] for r in train])
    texts, labels = [r["text"] for r in test], [r["intent"] for r in test]
    predicted = model.predict(texts)
    return {
        **score(labels, predicted, sorted(set(labels))),
        "typo_f1": typo_f1(model, texts, labels),
        "right": predicted == np.array(labels),
    }


def describe(params: dict) -> str:
    low, high = params["char_ngrams"]
    return (
        f"karakter {low}-{high}{' + kata 1-2' if params['words'] else ''}, C={params['C']:g}, "
        f"class_weight={params['class_weight'] or 'tidak'}, salinan typo={params['copies']}"
    )


def report(splits: dict, data_sha: str, entries: list[dict]) -> str:
    served_params = IntentModel().get_params()
    served = next(e for e in entries if e["params"] == served_params)
    best = best_of(entries)
    before, after = evaluate(served["params"], splits), evaluate(best["params"], splits)
    counts = {name: Counter(r["intent"] for r in rows) for name, rows in splits.items()}
    classes = sorted(counts["train"])
    ratio = max(counts["train"].values()) / min(counts["train"].values())

    def row(name: str, e: dict) -> str:
        diff = e["clean"] - served["clean"]
        return (
            f"| {name} | {e['clean'].mean():.3f} ± {e['clean'].std():.3f} | {diff.mean():+.3f} | "
            f"{(diff > 0).sum()}/{len(diff)} | {e['typo'].mean():.3f} | {(e['typo'] - served['typo']).mean():+.3f} |"
        )

    def only(name: str) -> dict:
        """The best setting among those that differ from the served model in this one parameter."""
        return best_of([e for e in entries if {k for k, v in e["params"].items() if v != served_params[k]} == {name}])

    lines = [
        "# Laporan tuning model intent",
        "",
        "Dibuat oleh `python -m eval.tune_intent --report`; jangan diubah dengan tangan.",
        "",
        f"- Data: `intent_v1.csv` (SHA-256 `{data_sha[:16]}…`), semuanya **sintetis**",
        f"- Pemilihan: GridSearchCV, {len(entries)} pengaturan, {FOLDS} lipatan per `group_id` × {len(REPEATS)} acakan, "
        "hanya pada train",
        f"- Typo: sekitar {TYPO_RATE:.0%} kata panjang dirusak (huruf tertukar, hilang, tombol sebelah, vokal dibuang). "
        "Data latih dan data uji memakai pembuat typo yang sama dengan seed berbeda, jadi skor typo cenderung optimistis",
        "- `test_beku` tidak ikut memilih pengaturan",
        "",
        "## Distribusi kelas",
        "",
        "| Kelas | Train | `test_beku` |",
        "|---|---|---|",
        *(f"| `{c}` | {counts['train'][c]} | {counts['test_beku'][c]} |" for c in classes),
        "",
        f"Kelas terbesar di train hanya {ratio:.2f} kali kelas terkecil.",
        "",
        "## Pengaruh tiap perubahan (validasi silang pada train)",
        "",
        "Selisih dihitung per lipatan terhadap model yang dipakai sekarang.",
        "",
        "| Pengaturan | Macro-F1 | Selisih | Lipatan yang naik | Macro-F1 teks typo | Selisih |",
        "|---|---|---|---|---|---|",
        row("Model sekarang", served),
        row("`class_weight=balanced` saja", only("class_weight")),
        row("Augmentasi typo saja", only("copies")),
        row("C terbaik saja", only("C")),
        row("Fitur kata saja", only("words")),
        row("**Terbaik dari grid**", best),
        "",
        f"- Model sekarang: {describe(served['params'])}",
        f"- Terbaik: {describe(best['params'])}",
        "",
        "## Sebelum dan sesudah di `test_beku`",
        "",
        "| Metrik | Sebelum | Sesudah | Selisih |",
        "|---|---|---|---|",
        *(
            f"| {name} | {before[k]:.3f} | {after[k]:.3f} | {after[k] - before[k]:+.3f} |"
            for name, k in (("Macro-F1", "macro_f1"), ("Akurasi", "accuracy"), ("Macro-F1 teks typo", "typo_f1"))
        ),
        *(
            f"| F1 `{c}` | {before['per_class'][c]['f1']:.3f} | {after['per_class'][c]['f1']:.3f} | "
            f"{after['per_class'][c]['f1'] - before['per_class'][c]['f1']:+.3f} |"
            for c in classes
        ),
        "",
        f"Dari {len(before['right'])} pesan, {int((~before['right'] & after['right']).sum())} yang tadinya salah menjadi benar "
        f"dan {int((before['right'] & ~after['right']).sum())} yang tadinya benar menjadi salah.",
    ]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data", type=Path, default=root.parents[1] / "data-science" / "datasets" / "intent_v1.csv")
    parser.add_argument("--report", type=Path, help="write the report to this file as well")
    args = parser.parse_args(argv)

    splits = load_dataset(args.data)
    text = report(splits, dataset_hash(args.data), search(splits["train"]))
    sys.stdout.reconfigure(encoding="utf-8")
    print(text)
    if args.report:
        args.report.write_text(text, encoding="utf-8", newline="\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
