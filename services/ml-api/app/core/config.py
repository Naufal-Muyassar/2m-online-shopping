import logging
import os
from dataclasses import dataclass, field
from pathlib import Path

from app.services.intent import DEFAULT_MODEL_DIR
from app.services.llm import DEFAULT_OLLAMA_URL
from app.services.rag import DEFAULT_KNOWLEDGE_DIR

# 500-char message plus 6 history turns of 1000 chars fits well under this, even JSON-escaped.
DEFAULT_MAX_BODY_BYTES = 64 * 1024
DEFAULT_PROMPTS_DIR = Path(__file__).resolve().parents[2] / "prompts"

logger = logging.getLogger("ml-api")


@dataclass(frozen=True)
class Settings:
    internal_key: str
    max_body_bytes: int = DEFAULT_MAX_BODY_BYTES
    model_dir: Path = DEFAULT_MODEL_DIR
    knowledge_dir: Path = DEFAULT_KNOWLEDGE_DIR
    prompts_dir: Path = DEFAULT_PROMPTS_DIR
    # "" turns a provider off: answers stay extractive and retrieval stays lexical.
    llm_provider: str = ""
    llm_model: str = ""
    embed_provider: str = ""
    embed_model: str = ""
    ollama_url: str = DEFAULT_OLLAMA_URL
    gemini_api_key: str = field(default="", repr=False)
    llm_timeout: float = 4.0
    # Whole /v1/chat budget; Node gives up after 8 s.
    chat_deadline: float = 6.5
    llm_rpm: int = 0
    llm_rpd: int = 0
    # Demo switch: makes every LLM call fail as "timeout", "quota" or "down". "" is normal operation.
    ai_chaos: str = ""


def _ai_chaos() -> str:
    mode = os.environ.get("AI_CHAOS", "").strip().lower()
    # Render sets RENDER on every service: a switch left on there would break the public assistant.
    if mode and os.environ.get("RENDER"):
        logger.warning("AI_CHAOS is ignored on Render")
        return ""
    return mode


def load_settings() -> Settings:
    return Settings(
        internal_key=os.environ.get("ML_API_KEY", ""),
        max_body_bytes=int(os.environ.get("ML_API_MAX_BODY_BYTES", DEFAULT_MAX_BODY_BYTES)),
        model_dir=Path(os.environ.get("ML_API_MODEL_DIR") or DEFAULT_MODEL_DIR),
        knowledge_dir=Path(os.environ.get("ML_API_KNOWLEDGE_DIR") or DEFAULT_KNOWLEDGE_DIR),
        llm_provider=os.environ.get("LLM_PROVIDER", "").strip().lower(),
        llm_model=os.environ.get("LLM_MODEL", "").strip(),
        embed_provider=os.environ.get("EMBED_PROVIDER", "").strip().lower(),
        embed_model=os.environ.get("EMBED_MODEL", "").strip(),
        ollama_url=os.environ.get("OLLAMA_URL") or DEFAULT_OLLAMA_URL,
        gemini_api_key=os.environ.get("GEMINI_API_KEY", ""),
        llm_timeout=float(os.environ.get("LLM_TIMEOUT_S") or 4.0),
        chat_deadline=float(os.environ.get("CHAT_DEADLINE_S") or 6.5),
        llm_rpm=int(os.environ.get("LLM_RPM") or 0),
        llm_rpd=int(os.environ.get("LLM_RPD") or 0),
        ai_chaos=_ai_chaos(),
    )
