from fastapi import APIRouter, Request, Security

from app.core.errors import AppError
from app.routers.intent import internal_key
from app.schemas.chat import MESSAGE_MAX, TURN_MAX, ChatRequest, ChatResponse

router = APIRouter(prefix="/v1", tags=["chat"], dependencies=[Security(internal_key)])


@router.post("/chat", response_model=ChatResponse, summary="Answer a customer question from the 2M knowledge base")
def chat(body: ChatRequest, request: Request) -> ChatResponse:
    if len(body.message) > MESSAGE_MAX:
        raise AppError(413, "AI_INPUT_TOO_LONG", "Message is too long", {"max": MESSAGE_MAX})
    if any(len(turn.text) > TURN_MAX for turn in body.history):
        raise AppError(413, "AI_INPUT_TOO_LONG", "A history turn is too long", {"max": TURN_MAX})
    service = request.app.state.chat
    if service is None:
        raise AppError(503, "AI_UNAVAILABLE", "Knowledge base is not loaded")
    # History is validated but not read: only the LLM layer (WP-14b) needs it, and it must mask it first.
    branch_id = body.context.branch_id if body.context else None
    return service.answer(body.message, str(branch_id) if branch_id else None)
