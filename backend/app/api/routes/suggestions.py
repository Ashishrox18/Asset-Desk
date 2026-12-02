"""AI Data-Quality Suggestions REST API endpoints."""

from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.schemas.quality import (
    AISuggestionResponse,
    GenerateSuggestionsRequest,
    GenerateSuggestionsResponse,
    SuggestionReviewRequest,
)
from app.services.suggestion_service import (
    approve_ai_suggestion,
    bulk_approve_suggestions,
    generate_ai_suggestions,
    list_ai_suggestions,
    list_paginated_suggestions_queue,
    reject_ai_suggestion,
)

router = APIRouter(prefix="/ai/suggestions", tags=["ai-suggestions"])


class BulkApproveRequest(BaseModel):
    suggestion_ids: list[str] = Field(..., min_length=1, max_length=25)
    reviewed_by: str = Field(default="IT Asset Manager", min_length=1, max_length=64)


@router.get("", response_model=list[AISuggestionResponse])
def read_suggestions(
    review_status: Literal["pending", "approved", "rejected", "stale", "all"] | None = Query(default=None),
    asset_tag: str | None = Query(default=None, max_length=32),
    db: Session = Depends(get_db),
) -> list[AISuggestionResponse]:
    rows = list_ai_suggestions(db, review_status=review_status, asset_tag=asset_tag)
    return [AISuggestionResponse.model_validate(r) for r in rows]


@router.get("/queue")
def read_suggestions_queue(
    review_status: Literal["pending", "approved", "rejected", "stale", "all"] = Query(default="pending"),
    issue_type: str | None = Query(default=None, max_length=64),
    search: str | None = Query(default=None, max_length=32),
    page: int = Query(default=1, ge=1, le=500),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    return list_paginated_suggestions_queue(
        db,
        review_status=review_status,
        issue_type=issue_type,
        search=search,
        page=page,
        page_size=page_size,
    )


@router.post("", response_model=GenerateSuggestionsResponse)
async def create_suggestions(
    payload: GenerateSuggestionsRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> GenerateSuggestionsResponse:
    return await generate_ai_suggestions(db, payload, settings=settings)


@router.post("/bulk-approve")
def bulk_approve(
    payload: BulkApproveRequest,
    db: Session = Depends(get_db),
) -> dict[str, object]:
    return bulk_approve_suggestions(
        db,
        payload.suggestion_ids,
        actor=payload.reviewed_by,
    )


@router.post("/{suggestion_id}/approve", response_model=AISuggestionResponse)
def approve_suggestion_endpoint(
    suggestion_id: str,
    payload: SuggestionReviewRequest | None = None,
    db: Session = Depends(get_db),
) -> AISuggestionResponse:
    actor = payload.reviewed_by if payload else "IT Asset Manager"
    row = approve_ai_suggestion(db, suggestion_id, actor=actor)
    return AISuggestionResponse.model_validate(row)


@router.post("/{suggestion_id}/reject", response_model=AISuggestionResponse)
def reject_suggestion_endpoint(
    suggestion_id: str,
    payload: SuggestionReviewRequest | None = None,
    db: Session = Depends(get_db),
) -> AISuggestionResponse:
    actor = payload.reviewed_by if payload else "IT Asset Manager"
    row = reject_ai_suggestion(db, suggestion_id, actor=actor)
    return AISuggestionResponse.model_validate(row)
