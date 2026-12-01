from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.intent import Intent

MESSAGE_MAX = 500
TURN_MAX = 1000
HISTORY_MAX = 6


class ChatTurn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Literal["user", "assistant"]
    # As for `message`, the upper limit is checked in the route so it answers 413.
    text: str = Field(min_length=1, json_schema_extra={"maxLength": TURN_MAX})


class ChatContext(BaseModel):
    model_config = ConfigDict(extra="forbid")

    branch_id: UUID | None = None


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message: str = Field(min_length=1, json_schema_extra={"maxLength": MESSAGE_MAX})
    history: list[ChatTurn] = Field(default_factory=list, max_length=HISTORY_MAX)
    context: ChatContext | None = None


class ChatSource(BaseModel):
    id: str
    title: str


class ChatUsage(BaseModel):
    model: str
    prompt_version: str
    input_tokens: int = Field(ge=0)
    output_tokens: int = Field(ge=0)
    latency_ms: int = Field(ge=0)
    cached: bool


class ChatResponse(BaseModel):
    # `model_version` is a contract field name, not pydantic's own namespace.
    model_config = ConfigDict(protected_namespaces=())

    answer: str = Field(min_length=1)
    intent: Intent
    sources: list[ChatSource]
    fallback_used: bool
    usage: ChatUsage
    model_version: str
