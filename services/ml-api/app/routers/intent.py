from fastapi import APIRouter, Request, Security
from fastapi.security import APIKeyHeader

from app.core.errors import AppError
from app.schemas.intent import TEXT_MAX, IntentRequest, IntentResponse

# InternalKeyMiddleware does the check; this only makes Swagger offer the header.
internal_key = APIKeyHeader(name="X-Internal-Key", auto_error=False)

router = APIRouter(prefix="/v1", tags=["intent"], dependencies=[Security(internal_key)])


@router.post("/intent", response_model=IntentResponse, summary="Classify one customer message into an intent")
def classify_intent(body: IntentRequest, request: Request) -> IntentResponse:
    if len(body.text) > TEXT_MAX:
        raise AppError(413, "AI_INPUT_TOO_LONG", "Text is too long", {"max": TEXT_MAX})
    model = request.app.state.intent_model
    if model is None:
        raise AppError(503, "AI_UNAVAILABLE", "Intent model is not loaded")
    return model.predict(body.text)
