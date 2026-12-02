"""Pydantic schemas for Device requests, responses, filters, and dashboard analytics."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.constants import CANONICAL_DEVICE_TYPES, CANONICAL_STATUSES
from app.services.csv_import import parse_strict_iso_date


class DeviceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    asset_tag: str
    serial_number: str | None = None
    device_type: str
    manufacturer: str
    model: str
    status: str
    assigned_to: str | None = None
    country: str
    purchase_date: str
    warranty_end: str
    cost: float | None = None
    created_at: datetime
    updated_at: datetime
    open_issue_count: int = 0
    warranty_state: Literal["expired", "expiring_soon", "active", "unknown"] = "unknown"


class DeviceUpdateRequest(BaseModel):
    serial_number: str | None = Field(default=None, max_length=64)
    device_type: str | None = Field(default=None, min_length=1, max_length=32)
    manufacturer: str | None = Field(default=None, min_length=1, max_length=64)
    model: str | None = Field(default=None, min_length=1, max_length=128)
    status: str | None = Field(default=None, min_length=1, max_length=32)
    assigned_to: str | None = Field(default=None, max_length=128)
    country: str | None = Field(default=None, min_length=1, max_length=64)
    purchase_date: str | None = Field(default=None, min_length=1, max_length=32)
    warranty_end: str | None = Field(default=None, min_length=1, max_length=32)
    cost: float | None = Field(default=None)

    @field_validator("serial_number", "assigned_to", mode="before")
    @classmethod
    def normalize_optional_strings(cls, value: Any) -> str | None:
        if value is None:
            return None
        cleaned = str(value).strip()
        return cleaned if cleaned else None

    @field_validator("device_type")
    @classmethod
    def validate_device_type(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().lower()
        if cleaned not in CANONICAL_DEVICE_TYPES:
            raise ValueError(
                f"Device type must be one of: {', '.join(CANONICAL_DEVICE_TYPES)}"
            )
        return cleaned

    @field_validator("status")
    @classmethod
    def validate_status(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if cleaned not in CANONICAL_STATUSES:
            raise ValueError(
                f"Status must be one of: {', '.join(CANONICAL_STATUSES)}"
            )
        return cleaned

    @field_validator("purchase_date", "warranty_end")
    @classmethod
    def validate_iso_date(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if parse_strict_iso_date(cleaned) is None:
            raise ValueError("Date must be a valid calendar date in YYYY-MM-DD format.")
        return cleaned

    @field_validator("cost")
    @classmethod
    def validate_cost(cls, value: float | None) -> float | None:
        if value is None:
            return None
        if value <= 0:
            raise ValueError("Cost must be a positive number greater than 0.")
        return round(float(value), 2)


class PaginationMeta(BaseModel):
    page: int
    page_size: int
    total_items: int
    total_pages: int


class DeviceListResponse(BaseModel):
    items: list[DeviceResponse]
    pagination: PaginationMeta


class DeviceFilterOptions(BaseModel):
    countries: list[str]
    statuses: list[str]
    device_types: list[str]


class CountItem(BaseModel):
    label: str
    count: int


class DashboardSummaryResponse(BaseModel):
    total_assets: int
    in_use_count: int
    in_stock_count: int
    in_repair_count: int
    retired_count: int
    devices_with_issues_count: int
    open_issues_count: int
    pending_suggestions_count: int
    warranty_expired_count: int
    warranty_expiring_90d_count: int
    status_breakdown: list[CountItem]
    country_breakdown: list[CountItem]
    issue_type_breakdown: list[CountItem]
    recent_updates: list[DeviceResponse]
