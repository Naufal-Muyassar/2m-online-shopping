from fastapi import APIRouter, Request, Security
from fastapi.security import APIKeyHeader

from app.core.errors import AppError
from app.schemas.sentiment import TEXT_MAX, SentimentRequest, SentimentResponse

# InternalKeyMiddleware does the check; this only makes Swagger offer the header.
internal_key = APIKeyHeader(name="X-Internal-Key", auto_error=False)

router = APIRouter(prefix="/v1", tags=["sentiment"], dependencies=[Security(internal_key)])


@router.post(
    "/sentiment",
    response_model=SentimentResponse,
    summary="Classify one review comment as positive or negative (trained on synthetic reviews)",
)
def classify_sentiment(body: SentimentRequest, request: Request) -> SentimentResponse:
    if len(body.text) > TEXT_MAX:
        raise AppError(413, "AI_INPUT_TOO_LONG", "Text is too long", {"max": TEXT_MAX})
    model = request.app.state.sentiment_model
    if model is None:
        raise AppError(503, "AI_UNAVAILABLE", "Sentiment model is not loaded")
    label, confidence = model.predict(body.text)
    return SentimentResponse(sentiment=label, confidence=confidence, model_version=model.version)
