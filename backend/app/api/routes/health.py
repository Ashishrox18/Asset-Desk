"""Health check endpoint verifying database connectivity and runtime mode."""

from fastapi import APIRouter, Depends
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.session import get_db
from app.models.device import Device
from app.schemas.quality import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def health_check(db: Session = Depends(get_db)) -> HealthResponse:
    settings = get_settings()
    db.execute(text("SELECT 1"))
    device_count = int(db.scalar(select(func.count(Device.asset_tag))) or 0)
    provider = settings.effective_ai_provider
    return HealthResponse(
        status="ok",
        database="connected",
        ai_provider=provider,
        ai_is_mock=(provider == "mock"),
        device_count=device_count,
    )
