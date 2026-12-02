"""Audit logging helper service."""

from typing import Any

from sqlalchemy.orm import Session

from app.models.quality import AuditLog


def record_audit_event(
    db: Session,
    *,
    action: str,
    asset_tag: str | None = None,
    actor: str = "system",
    details: dict[str, Any] | None = None,
) -> AuditLog:
    """Append an immutable event to the audit_logs table."""
    entry = AuditLog(
        action=action,
        asset_tag=asset_tag,
        actor=actor,
        details=details or {},
    )
    db.add(entry)
    return entry
