"""The tuning report compares against the served model, so its defaults must stay that model."""

import random
from pathlib import Path

import numpy as np

from app import train
from eval import tune_intent as tune

DATASET = Path(__file__).resolve().parents[3] / "data-science" / "datasets" / "intent_v1.csv"


def test_defaults_are_the_served_model():
    splits = train.load_dataset(DATASET)
    x, y = [r["text"] for r in splits["train"]], [r["intent"] for r in splits["train"]]
    test = [r["text"] for r in splits["test_beku"]]
    served = train.build("A").fit(x, y)
    assert np.allclose(tune.IntentModel().fit(x, y).model_.predict_proba(test), served.predict_proba(test))


def test_typos_are_repeatable_and_keep_mask_tokens():
    text = "pesanan [kode_pesanan] saya belum sampai, tolong hubungi [nomor]"
    first = tune.add_typos(text, random.Random(1), rate=1.0)
    assert first == tune.add_typos(text, random.Random(1), rate=1.0)
    assert first != tune.normalize(text)
    assert "[kode_pesanan]" in first and "[nomor]" in first
    assert tune.add_typos(text, random.Random(1), rate=0.0) == tune.normalize(text)


def test_best_setting_is_chosen_on_clean_validation_rows():
    entries = [
        {"clean": np.array([0.8, 0.8]), "typo": np.array([0.9, 0.9])},
        {"clean": np.array([0.7, 1.0]), "typo": np.array([0.1, 0.1])},
    ]
    assert tune.best_of(entries) is entries[1]
