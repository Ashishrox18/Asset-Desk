"""Data Quality issues API endpoints."""

from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.quality import (
    DataQualityIssueResponse,
    IssueListResponse,
    ResolveIssueRequest,
)
from app.services.copilot_tools import (
    get_data_quality_command_summary,
    get_warranty_overview,
)
from app.services.data_quality import (
    list_quality_issues,
    reconcile_data_quality_issues,
    resolve_issue_manually,
)

router = APIRouter(prefix="/data-quality", tags=["data-quality"])


@router.get("/summary", response_model=dict[str, int])
def read_quality_summary(db: Session = Depends(get_db)) -> dict[str, int]:
    """Return actionable Data Quality Command Center metrics."""
    return get_data_quality_command_summary(db)


@router.get("/warranty-summary", response_model=dict[str, int])
def read_warranty_summary(db: Session = Depends(get_db)) -> dict[str, int]:
    """Return real DB warranty lifecycle and anomaly counts."""
    return get_warranty_overview(db)


@router.get("/issues", response_model=IssueListResponse)
def read_issues(
    resolution_status: Literal["open", "approved", "rejected", "resolved", "all"] = Query(default="open"),
    severity: Literal["critical", "high", "medium", "low"] | None = Query(default=None),
    issue_type: str | None = Query(default=None, max_length=64),
    asset_tag: str | None = Query(default=None, max_length=32),
    db: Session = Depends(get_db),
) -> IssueListResponse:
    return list_quality_issues(
        db,
        resolution_status=resolution_status,
        severity=severity,
        issue_type=issue_type,
        asset_tag=asset_tag,
    )


@router.post("/scan", response_model=dict[str, int])
def trigger_quality_scan(db: Session = Depends(get_db)) -> dict[str, int]:
    """Re-run deterministic validation rules across all devices."""
    return reconcile_data_quality_issues(db)


@router.post("/issues/{issue_id}/resolve", response_model=DataQualityIssueResponse)
def resolve_issue(
    issue_id: str,
    payload: ResolveIssueRequest,
    db: Session = Depends(get_db),
) -> DataQualityIssueResponse:
    issue = resolve_issue_manually(db, issue_id, resolution_status=payload.resolution_status)
    return DataQualityIssueResponse.model_validate(issue)
