"""Loads the model written by app.train and classifies one message."""

import json
import logging
from dataclasses import dataclass
from pathlib import Path
from typing import Any, get_args

import joblib

from app.schemas.intent import Intent, IntentResponse, IntentScore

logger = logging.getLogger("ml-api")

# services/ml-api/models in a checkout, /srv/models in the image.
DEFAULT_MODEL_DIR = Path(__file__).resolve().parents[2] / "models"
MAX_ALTERNATIVES = 2


@dataclass(frozen=True)
class IntentModel:
    estimator: Any
    version: str

    def predict(self, text: str) -> IntentResponse:
        # The saved pipeline runs app.preprocess.normalize itself, as in training.
        probabilities = self.estimator.predict_proba([text])[0]
        ranked = sorted(zip(self.estimator.classes_, probabilities), key=lambda pair: pair[1], reverse=True)
        scores = [IntentScore(intent=str(name), confidence=float(p)) for name, p in ranked]
        return IntentResponse(
            intent=scores[0].intent,
            confidence=scores[0].confidence,
            alternatives=scores[1 : 1 + MAX_ALTERNATIVES],
            model_version=self.version,
        )


def load_intent_model(model_dir: Path) -> IntentModel | None:
    """None when there is no usable model: the service still starts and /v1/intent answers AI_UNAVAILABLE.

    joblib.load runs code from the file, so model_dir must only hold what app.train wrote.
    """
    try:
        meta = json.loads((model_dir / "intent_meta.json").read_text(encoding="utf-8"))
        estimator = joblib.load(model_dir / "intent.joblib")
        unknown = {str(c) for c in estimator.classes_} - set(get_args(Intent))
        if unknown:
            raise ValueError(f"classes outside the contract: {sorted(unknown)}")
        return IntentModel(estimator=estimator, version=meta["model_version"])
    except Exception:
        logger.exception("no usable intent model in %s", model_dir)
        return None
