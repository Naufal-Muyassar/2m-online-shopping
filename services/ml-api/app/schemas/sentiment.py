from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

# Mirrors the Sentiment enum in contracts/ml-api.openapi.json. "netral" is not a model output.
Sentiment = Literal["positif", "negatif"]

TEXT_MAX = 500


class SentimentRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # The upper limit is checked in the route: the contract wants 413, not a 400 validation error.
    text: str = Field(min_length=1, json_schema_extra={"maxLength": TEXT_MAX})


class SentimentResponse(BaseModel):
    # `model_version` is a contract field name, not pydantic's own namespace.
    model_config = ConfigDict(protected_namespaces=())

    sentiment: Sentiment
    confidence: float = Field(ge=0, le=1)
    model_version: str
