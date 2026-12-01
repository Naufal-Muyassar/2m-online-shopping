import logging

from fastapi import FastAPI

from app.core.config import Settings, load_settings
from app.core.errors import register_error_handlers
from app.core.middleware import BodyLimitMiddleware, InternalKeyMiddleware
from app.routers import chat, health, intent
from app.services.chat import ChatService
from app.services.intent import IntentModel, load_intent_model
from app.services.rag import load_knowledge_base, load_thresholds


def create_chat_service(settings: Settings, intent_model: IntentModel | None) -> ChatService | None:
    knowledge = load_knowledge_base(settings.knowledge_dir)
    if knowledge is None:
        return None
    return ChatService(knowledge, load_thresholds(settings.knowledge_dir, knowledge.version), intent_model)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or load_settings()
    # Uvicorn only configures its own loggers; without this the chat decision lines are dropped.
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    app = FastAPI(
        title="2M ml-api (internal)",
        version="0.2.1",
        description="Internal ML service. Only the Node API calls it; /v1 requires `X-Internal-Key`.",
    )
    app.state.settings = settings
    app.state.intent_model = load_intent_model(settings.model_dir)
    app.state.chat = create_chat_service(settings, app.state.intent_model)
    register_error_handlers(app)
    # The middleware added last runs first: the key is checked before the body is read.
    app.add_middleware(BodyLimitMiddleware, max_bytes=settings.max_body_bytes)
    app.add_middleware(InternalKeyMiddleware, key=settings.internal_key)
    app.include_router(health.router)
    app.include_router(intent.router)
    app.include_router(chat.router)
    return app


app = create_app()
