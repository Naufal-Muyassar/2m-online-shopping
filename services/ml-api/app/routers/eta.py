from fastapi import APIRouter, Request, Security
from fastapi.security import APIKeyHeader

from app.core.errors import AppError
from app.schemas.eta import EtaRequest, EtaResponse

# InternalKeyMiddleware does the check; this only makes Swagger offer the header.
internal_key = APIKeyHeader(name="X-Internal-Key", auto_error=False)

router = APIRouter(prefix="/v1", tags=["eta"], dependencies=[Security(internal_key)])


@router.post(
    "/predict/eta",
    response_model=EtaResponse,
    summary="Predict minutes from courier claim to delivery (trained on simulated orders)",
)
def predict_eta(body: EtaRequest, request: Request) -> EtaResponse:
    model = request.app.state.eta_model
    if model is None:
        raise AppError(503, "AI_UNAVAILABLE", "ETA model is not loaded")
    p = model.predict(
        distance_km=body.distance_km,
        weight_kg=body.weight_kg,
        item_count=body.item_count,
        hour=body.hour,
        dow=body.dow,
        motor_cluster=body.motor_cluster,
    )
    return EtaResponse(
        eta_minutes=p.eta_minutes,
        eta_range_minutes=list(p.eta_range_minutes),
        weight_imputed=p.weight_imputed,
        model_version=model.version,
    )
