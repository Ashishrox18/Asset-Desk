"""Audit log query API endpoints."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.quality import AuditLog
from app.schemas.quality import AuditLogResponse

router = APIRouter(prefix="/audit-log", tags=["audit-log"])


@router.get("", response_model=list[AuditLogResponse])
def read_audit_log(
    asset_tag: str | None = Query(default=None, max_length=32),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
) -> list[AuditLogResponse]:
    stmt = select(AuditLog)
    if asset_tag:
        stmt = stmt.where(AuditLog.asset_tag == asset_tag)
    stmt = stmt.order_by(AuditLog.created_at.desc()).limit(limit)
    rows = list(db.scalars(stmt).all())
    return [AuditLogResponse.model_validate(r) for r in rows]
