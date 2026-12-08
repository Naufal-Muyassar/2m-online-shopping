from fastapi import APIRouter, Request

from app.schemas.health import HealthResponse

router = APIRouter(tags=["meta"])


@router.get("/health", response_model=HealthResponse, summary="Liveness and dependency status")
def get_health(request: Request) -> HealthResponse:
    # Only local state: Render polls this, so calling the LLM here would burn the quota.
    model = request.app.state.intent_model
    sentiment = request.app.state.sentiment_model
    chat = request.app.state.chat
    llm = "up" if chat and chat.llm_up else "down"
    return HealthResponse(
        status="ok",
        model_version=model.version if model else "none",
        sentiment_model_version=sentiment.version if sentiment else "none",
        llm=llm,
    )
