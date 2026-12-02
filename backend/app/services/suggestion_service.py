"""Human-approved AI suggestion workflow service."""

import logging
from math import ceil

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.errors import AppError, ConflictError, NotFoundError, ValidationAppError
from app.db.base import utc_now
from app.models.quality import AISuggestion, DataQualityIssue
from app.schemas.device import DeviceUpdateRequest, PaginationMeta
from app.schemas.quality import (
    AISuggestionResponse,
    GenerateSuggestionsRequest,
    GenerateSuggestionsResponse,
)
from app.services.ai_provider import generate_suggestion_for_issue
from app.services.audit import record_audit_event
from app.services.data_quality import reconcile_data_quality_issues
from app.services.device_service import apply_device_update, get_device_or_404

logger = logging.getLogger("asset_desk.suggestions")


def _serialize_field_value(value: object) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text if text != "" else None


def _build_device_patch(field_name: str, suggested_value: str | None) -> DeviceUpdateRequest:
    if field_name == "cost":
        if suggested_value is None:
            raise ValidationAppError("Cannot apply null cost suggestion.")
        return DeviceUpdateRequest(cost=float(suggested_value))
    if field_name == "assigned_to":
        return DeviceUpdateRequest(assigned_to=suggested_value or None)
    if field_name == "country":
        return DeviceUpdateRequest(country=suggested_value)
    if field_name == "status":
        return DeviceUpdateRequest(status=suggested_value)
    if field_name == "manufacturer":
        return DeviceUpdateRequest(manufacturer=suggested_value)
    if field_name == "purchase_date":
        return DeviceUpdateRequest(purchase_date=suggested_value)
    if field_name == "warranty_end":
        return DeviceUpdateRequest(warranty_end=suggested_value)
    if field_name == "serial_number":
        return DeviceUpdateRequest(serial_number=suggested_value)
    if field_name == "device_type":
        return DeviceUpdateRequest(device_type=suggested_value)
    raise ValidationAppError(f"Field '{field_name}' cannot be patched via AI suggestion.")


async def generate_ai_suggestions(
    db: Session,
    payload: GenerateSuggestionsRequest,
    settings: Settings | None = None,
) -> GenerateSuggestionsResponse:
    """Generate structured AI correction proposals for open data-quality issues without altering devices."""
    cfg = settings or get_settings()
    stmt = select(DataQualityIssue).where(DataQualityIssue.resolution_status == "open")

    if payload.issue_ids:
        stmt = stmt.where(DataQualityIssue.id.in_(payload.issue_ids))
    elif payload.asset_tags:
        stmt = stmt.where(DataQualityIssue.asset_tag.in_(payload.asset_tags))

    stmt = stmt.order_by(DataQualityIssue.asset_tag.asc(), DataQualityIssue.created_at.asc())
    issues = list(db.scalars(stmt.limit(payload.limit)).all())

    generated: list[AISuggestionResponse] = []
    errors: list[dict[str, str]] = []

    for issue in issues:
        device = get_device_or_404(db, issue.asset_tag)
        current_field_val = _serialize_field_value(getattr(device, issue.field_name))

        # Prevent duplicate active pending suggestions for the same unchanged issue
        existing_pending = db.scalar(
            select(AISuggestion).where(
                AISuggestion.issue_id == issue.id,
                AISuggestion.review_status == "pending",
            )
        )
        if existing_pending is not None:
            if existing_pending.original_value == current_field_val:
                generated.append(AISuggestionResponse.model_validate(existing_pending))
                continue
            existing_pending.review_status = "stale"

        try:
            result = await generate_suggestion_for_issue(device, issue, cfg)
        except AppError as exc:
            errors.append(
                {
                    "issue_id": issue.id,
                    "asset_tag": issue.asset_tag,
                    "code": exc.code,
                    "message": exc.message,
                }
            )
            continue

        suggestion = AISuggestion(
            issue_id=issue.id,
            asset_tag=device.asset_tag,
            field_name=result.proposal.field,
            original_value=current_field_val,
            suggested_value=result.proposal.suggested_value,
            reason=result.proposal.reason,
            confidence=result.proposal.confidence,
            provider=result.provider,
            model_name=result.model_name,
            is_mock=result.is_mock,
            validation_status=result.validation_status,
            review_status="pending",
        )
        db.add(suggestion)
        db.flush()

        record_audit_event(
            db,
            action="suggestion_generated",
            asset_tag=device.asset_tag,
            actor=f"ai:{result.provider}",
            details={
                "suggestion_id": suggestion.id,
                "issue_id": issue.id,
                "field_name": suggestion.field_name,
                "is_mock": result.is_mock,
                "validation_status": result.validation_status,
                "confidence": suggestion.confidence,
            },
        )
        db.commit()
        db.refresh(suggestion)
        generated.append(AISuggestionResponse.model_validate(suggestion))

    return GenerateSuggestionsResponse(
        generated=generated,
        errors=errors,
        provider=cfg.effective_ai_provider,
        is_mock=(cfg.effective_ai_provider == "mock"),
    )


def list_ai_suggestions(
    db: Session,
    *,
    review_status: str | None = None,
    asset_tag: str | None = None,
) -> list[AISuggestion]:
    stmt = select(AISuggestion)
    if review_status and review_status != "all":
        stmt = stmt.where(AISuggestion.review_status == review_status)
    if asset_tag:
        stmt = stmt.where(AISuggestion.asset_tag == asset_tag)
    stmt = stmt.order_by(AISuggestion.created_at.desc(), AISuggestion.asset_tag.asc())
    return list(db.scalars(stmt).all())


def list_paginated_suggestions_queue(
    db: Session,
    *,
    review_status: str | None = "pending",
    issue_type: str | None = None,
    search: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> dict[str, object]:
    """Return paginated, filterable AI suggestions queue beyond the first 10 records."""
    stmt = select(AISuggestion)
    if review_status and review_status != "all":
        stmt = stmt.where(AISuggestion.review_status == review_status)
    if search and search.strip():
        stmt = stmt.where(AISuggestion.asset_tag.ilike(f"%{search.strip()}%"))
    if issue_type and issue_type.strip():
        matching_issue_ids = select(DataQualityIssue.id).where(DataQualityIssue.issue_type == issue_type.strip())
        stmt = stmt.where(AISuggestion.issue_id.in_(matching_issue_ids))

    total_items = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    total_pages = max(1, ceil(total_items / page_size)) if total_items else 1

    rows = list(
        db.scalars(
            stmt.order_by(AISuggestion.created_at.desc(), AISuggestion.id.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
    )
    return {
        "items": [AISuggestionResponse.model_validate(r) for r in rows],
        "pagination": PaginationMeta(
            page=page,
            page_size=page_size,
            total_items=total_items,
            total_pages=total_pages,
        ),
    }


def approve_ai_suggestion(
    db: Session,
    suggestion_id: str,
    *,
    actor: str = "IT Asset Manager",
) -> AISuggestion:
    """Explicit human approval endpoint: verifies freshness, applies validated update, and audits."""
    suggestion = db.scalar(select(AISuggestion).where(AISuggestion.id == suggestion_id))
    if suggestion is None:
        raise NotFoundError("AISuggestion", suggestion_id)

    if suggestion.review_status != "pending":
        raise ConflictError(
            f"Suggestion is already '{suggestion.review_status}' and cannot be approved.",
            details={"review_status": suggestion.review_status},
        )

    if suggestion.validation_status != "valid" or (
        suggestion.suggested_value is None and suggestion.field_name != "assigned_to"
    ):
        raise ValidationAppError(
            "This suggestion requires manual operator verification and cannot be auto-applied. "
            "Edit the device record directly.",
            details={"validation_status": suggestion.validation_status},
        )

    device = get_device_or_404(db, suggestion.asset_tag)
    current_val = _serialize_field_value(getattr(device, suggestion.field_name))
    if current_val != suggestion.original_value:
        suggestion.review_status = "stale"
        db.commit()
        raise ConflictError(
            "Device record changed since this suggestion was generated. Marked as stale; please regenerate.",
            details={
                "expected_original": suggestion.original_value,
                "current_value": current_val,
            },
        )

    patch_payload = _build_device_patch(suggestion.field_name, suggestion.suggested_value)

    if suggestion.issue_id:
        linked_issue = db.scalar(select(DataQualityIssue).where(DataQualityIssue.id == suggestion.issue_id))
        if linked_issue is not None and linked_issue.resolution_status == "open":
            linked_issue.resolution_status = "approved"

    apply_device_update(
        db,
        device.asset_tag,
        patch_payload,
        actor=actor,
        source_action="suggestion_approved",
    )

    suggestion.review_status = "approved"
    suggestion.reviewed_by = actor
    suggestion.reviewed_at = utc_now()
    db.commit()
    db.refresh(suggestion)
    return suggestion


def reject_ai_suggestion(
    db: Session,
    suggestion_id: str,
    *,
    actor: str = "IT Asset Manager",
) -> AISuggestion:
    """Reject a pending AI suggestion without modifying the underlying device record."""
    suggestion = db.scalar(select(AISuggestion).where(AISuggestion.id == suggestion_id))
    if suggestion is None:
        raise NotFoundError("AISuggestion", suggestion_id)

    if suggestion.review_status != "pending":
        raise ConflictError(
            f"Suggestion is already '{suggestion.review_status}' and cannot be rejected.",
            details={"review_status": suggestion.review_status},
        )

    suggestion.review_status = "rejected"
    suggestion.reviewed_by = actor
    suggestion.reviewed_at = utc_now()

    if suggestion.issue_id:
        linked_issue = db.scalar(select(DataQualityIssue).where(DataQualityIssue.id == suggestion.issue_id))
        if linked_issue is not None and linked_issue.resolution_status == "open":
            linked_issue.resolution_status = "rejected"

    record_audit_event(
        db,
        action="suggestion_rejected",
        asset_tag=suggestion.asset_tag,
        actor=actor,
        details={
            "suggestion_id": suggestion.id,
            "field_name": suggestion.field_name,
            "rejected_value": suggestion.suggested_value,
        },
    )
    db.commit()
    db.refresh(suggestion)
    return suggestion


def bulk_approve_suggestions(
    db: Session,
    suggestion_ids: list[str],
    *,
    actor: str = "IT Asset Manager",
) -> dict[str, object]:
    """Explicit bulk approval of individually validated suggestions."""
    approved_ids: list[str] = []
    failed: list[dict[str, str]] = []
    for sid in suggestion_ids:
        try:
            approve_ai_suggestion(db, sid, actor=actor)
            approved_ids.append(sid)
        except AppError as exc:
            failed.append({"id": sid, "code": exc.code, "message": exc.message})
    reconcile_data_quality_issues(db)
    return {"approved_ids": approved_ids, "failed": failed}
