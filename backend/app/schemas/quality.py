"""Pydantic schemas for Data Quality Issues, AI Suggestions, and Audit Logs."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class DataQualityIssueResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    issue_key: str
    asset_tag: str
    field_name: str
    issue_type: str
    severity: Literal["critical", "high", "medium", "low"]
    original_value: str | None = None
    explanation: str
    suggested_correction: str | None = None
    resolution_status: Literal["open", "approved", "rejected", "resolved"]
    created_at: datetime
    updated_at: datetime


class IssueGroupSummary(BaseModel):
    issue_type: str
    severity: str
    count: int


class IssueListResponse(BaseModel):
    items: list[DataQualityIssueResponse]
    total: int
    grouped_by_type: list[IssueGroupSummary]
    grouped_by_severity: list[dict[str, Any]]


class GenerateSuggestionsRequest(BaseModel):
    issue_ids: list[str] = Field(default_factory=list, max_length=25)
    asset_tags: list[str] = Field(default_factory=list, max_length=25)
    limit: int = Field(default=10, ge=1, le=25)


class AIProposalPayload(BaseModel):
    """Strict schema enforced on all LLM and mock provider responses."""

    asset_tag: str = Field(..., min_length=1, max_length=32)
    field: Literal[
        "country",
        "status",
        "manufacturer",
        "purchase_date",
        "warranty_end",
        "assigned_to",
        "cost",
        "serial_number",
    ]
    original_value: str | None = None
    suggested_value: str | None = None
    reason: str = Field(..., min_length=3, max_length=500)
    confidence: float = Field(..., ge=0.0, le=1.0)


class AISuggestionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    issue_id: str | None = None
    asset_tag: str
    field_name: str
    original_value: str | None = None
    suggested_value: str | None = None
    reason: str
    confidence: float
    provider: str
    model_name: str
    is_mock: bool
    validation_status: str
    review_status: str
    reviewed_by: str | None = None
    reviewed_at: datetime | None = None
    created_at: datetime


class GenerateSuggestionsResponse(BaseModel):
    generated: list[AISuggestionResponse]
    errors: list[dict[str, str]] = Field(default_factory=list)
    provider: str
    is_mock: bool


class SuggestionReviewRequest(BaseModel):
    reviewed_by: str = Field(default="IT Asset Manager", min_length=1, max_length=64)


class ResolveIssueRequest(BaseModel):
    resolution_status: Literal["resolved", "rejected"] = "resolved"


class AuditLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    action: str
    asset_tag: str | None = None
    actor: str
    details: dict[str, Any]
    created_at: datetime


class HealthResponse(BaseModel):
    status: str
    database: str
    ai_provider: str
    ai_is_mock: bool
    device_count: int
