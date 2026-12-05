from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

# Mirrors EtaRequest and EtaResponse in contracts/ml-api.openapi.json.


class EtaRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    distance_km: float = Field(gt=0, le=100)
    weight_kg: float | None = Field(ge=0)
    item_count: int = Field(ge=1)
    hour: float = Field(ge=0, lt=24)
    dow: int = Field(ge=0, le=6)
    motor_cluster: Literal["A", "B"] | None = None


class EtaResponse(BaseModel):
    # `model_version` is a contract field name, not pydantic's own namespace.
    model_config = ConfigDict(protected_namespaces=())

    eta_minutes: int = Field(ge=1)
    eta_range_minutes: list[int] = Field(min_length=2, max_length=2)
    weight_imputed: bool
    model_version: str
