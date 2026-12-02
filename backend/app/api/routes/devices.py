"""Devices REST API endpoints."""

from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.device import (
    DeviceFilterOptions,
    DeviceListResponse,
    DeviceResponse,
    DeviceUpdateRequest,
)
from app.services.device_service import (
    apply_device_update,
    get_device_detail,
    get_device_filters,
    get_paginated_devices,
)

router = APIRouter(prefix="/devices", tags=["devices"])


@router.get("/filters", response_model=DeviceFilterOptions)
def read_filter_options(db: Session = Depends(get_db)) -> DeviceFilterOptions:
    return get_device_filters(db)


@router.get("", response_model=DeviceListResponse)
def read_devices(
    search: str | None = Query(default=None, max_length=120),
    country: str | None = Query(default=None, max_length=64),
    status: str | None = Query(default=None, max_length=32),
    device_type: str | None = Query(default=None, max_length=32),
    warranty_state: Literal["expired", "expiring_soon", "active", "missing_or_invalid", "invalid_relationship"]
    | None = Query(default=None),
    has_open_issues: bool | None = Query(default=None),
    sort_by: Literal[
        "asset_tag",
        "device_type",
        "manufacturer",
        "model",
        "status",
        "assigned_to",
        "country",
        "purchase_date",
        "warranty_end",
        "cost",
        "updated_at",
    ] = Query(default="asset_tag"),
    sort_order: Literal["asc", "desc"] = Query(default="asc"),
    page: int = Query(default=1, ge=1, le=500),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
) -> DeviceListResponse:
    return get_paginated_devices(
        db,
        search=search,
        country=country,
        status=status,
        device_type=device_type,
        warranty_state=warranty_state,
        has_open_issues=has_open_issues,
        sort_by=sort_by,
        sort_order=sort_order,
        page=page,
        page_size=page_size,
    )


@router.get("/{asset_tag}", response_model=DeviceResponse)
def read_device(asset_tag: str, db: Session = Depends(get_db)) -> DeviceResponse:
    return get_device_detail(db, asset_tag)


@router.patch("/{asset_tag}", response_model=DeviceResponse)
def update_device(
    asset_tag: str,
    payload: DeviceUpdateRequest,
    db: Session = Depends(get_db),
) -> DeviceResponse:
    apply_device_update(db, asset_tag, payload)
    return get_device_detail(db, asset_tag)
