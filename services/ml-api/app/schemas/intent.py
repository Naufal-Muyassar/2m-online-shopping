from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

# Mirrors the Intent enum in contracts/ml-api.openapi.json.
Intent = Literal["cek_pesanan", "tanya_ongkir", "tanya_produk", "info_umum", "komplain", "di_luar_konteks"]

TEXT_MAX = 500


class IntentRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # The upper limit is checked in the route: the contract wants 413, not a 400 validation error.
    text: str = Field(min_length=1, json_schema_extra={"maxLength": TEXT_MAX})


class IntentScore(BaseModel):
    intent: Intent
    confidence: float = Field(ge=0, le=1)


class IntentResponse(BaseModel):
    # `model_version` is a contract field name, not pydantic's own namespace.
    model_config = ConfigDict(protected_namespaces=())

    intent: Intent
    confidence: float = Field(ge=0, le=1)
    alternatives: list[IntentScore] = Field(max_length=2)
    model_version: str
