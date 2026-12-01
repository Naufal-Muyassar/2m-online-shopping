import os
from dataclasses import dataclass
from pathlib import Path

from app.services.intent import DEFAULT_MODEL_DIR
from app.services.rag import DEFAULT_KNOWLEDGE_DIR

# 500-char message plus 6 history turns of 1000 chars fits well under this, even JSON-escaped.
DEFAULT_MAX_BODY_BYTES = 64 * 1024


@dataclass(frozen=True)
class Settings:
    internal_key: str
    max_body_bytes: int = DEFAULT_MAX_BODY_BYTES
    model_dir: Path = DEFAULT_MODEL_DIR
    knowledge_dir: Path = DEFAULT_KNOWLEDGE_DIR


def load_settings() -> Settings:
    return Settings(
        internal_key=os.environ.get("ML_API_KEY", ""),
        max_body_bytes=int(os.environ.get("ML_API_MAX_BODY_BYTES", DEFAULT_MAX_BODY_BYTES)),
        model_dir=Path(os.environ.get("ML_API_MODEL_DIR") or DEFAULT_MODEL_DIR),
        knowledge_dir=Path(os.environ.get("ML_API_KNOWLEDGE_DIR") or DEFAULT_KNOWLEDGE_DIR),
    )
