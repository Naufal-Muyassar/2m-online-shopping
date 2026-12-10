import logging
import threading

from fastapi import FastAPI

from app.core.config import Settings, load_settings
from app.core.errors import register_error_handlers
from app.core.middleware import BodyLimitMiddleware, InternalKeyMiddleware
from app.routers import chat, eta, health, intent, sentiment
from app.eta import load_eta_model
from app.sentiment import load_sentiment_model
from app.services.chat import PROMPT_VERSION, ChatService
from app.services.intent import IntentModel, load_intent_model
from app.services.llm import ChaosLLM, create_embedder, create_llm
from app.services.rag import DenseIndex, load_knowledge_base, load_thresholds
from app.services.resilience import CircuitBreaker, RateLimiter

logger = logging.getLogger("ml-api")


def warm_up(llm) -> None:
    """Loads a local model in the background, so the first question does not wait for it and time out."""
    try:
        llm.warm_up()
    except Exception as exc:
        # The type is enough; a failed warm-up only means the first questions fall back to quotes.
        logger.warning("llm warm-up failed (%s)", type(exc).__name__)
        return
    logger.info("llm warmed up: %s", llm.model)


def create_chat_service(settings: Settings, intent_model: IntentModel | None) -> ChatService | None:
    knowledge = load_knowledge_base(settings.knowledge_dir)
    if knowledge is None:
        return None

    # A broken AI configuration degrades to extractive answers; it must not stop the service.
    llm, system_prompt, embedder = None, "", None
    try:
        if settings.ai_chaos:
            llm = ChaosLLM(settings.ai_chaos)
            logger.warning("AI_CHAOS=%s: every LLM call fails on purpose", settings.ai_chaos)
        else:
            llm = create_llm(settings.llm_provider, settings.llm_model, settings.ollama_url, settings.gemini_api_key)
        if llm:
            system_prompt = (settings.prompts_dir / f"{PROMPT_VERSION}.md").read_text(encoding="utf-8")
    except (ValueError, OSError) as exc:
        logger.error("LLM disabled: %s", exc)
        llm = None
    try:
        embedder = create_embedder(
            settings.embed_provider, settings.embed_model, settings.ollama_url, settings.gemini_api_key
        )
    except ValueError as exc:
        logger.error("dense retrieval disabled: %s", exc)
    if llm and hasattr(llm, "warm_up"):
        threading.Thread(target=warm_up, args=(llm,), daemon=True).start()
    if llm and llm.name == "gemini" and not (settings.llm_rpm and settings.llm_rpd):
        logger.warning("LLM_RPM and LLM_RPD should be set below the provider's free tier limits")

    thresholds = load_thresholds(settings.knowledge_dir, knowledge.version, embedder.model if embedder else None)
    dense = None
    # Without a calibrated threshold the index would never be used, so it is not built.
    if embedder and thresholds.t_dense is not None:
        dense = DenseIndex(knowledge.passages, embedder, CircuitBreaker())
        dense.start_build()
    return ChatService(
        knowledge,
        thresholds,
        intent_model,
        llm=llm,
        dense=dense,
        system_prompt=system_prompt,
        limiter=RateLimiter(settings.llm_rpm, settings.llm_rpd),
        llm_timeout=settings.llm_timeout,
        deadline=settings.chat_deadline,
    )


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or load_settings()
    # Uvicorn only configures its own loggers; without this the chat decision lines are dropped.
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    app = FastAPI(
        title="2M ml-api (internal)",
        version="0.3.0",
        description="Internal ML service. Only the Node API calls it; /v1 requires `X-Internal-Key`.",
    )
    app.state.settings = settings
    app.state.intent_model = load_intent_model(settings.model_dir)
    app.state.chat = create_chat_service(settings, app.state.intent_model)
    app.state.eta_model = load_eta_model(settings.model_dir)
    app.state.sentiment_model = load_sentiment_model(settings.model_dir)
    register_error_handlers(app)
    # The middleware added last runs first: the key is checked before the body is read.
    app.add_middleware(BodyLimitMiddleware, max_bytes=settings.max_body_bytes)
    app.add_middleware(InternalKeyMiddleware, key=settings.internal_key)
    app.include_router(health.router)
    app.include_router(intent.router)
    app.include_router(chat.router)
    app.include_router(eta.router)
    app.include_router(sentiment.router)
    return app


app = create_app()
