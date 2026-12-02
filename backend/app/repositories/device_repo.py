"""Database repository for Device queries and pagination."""

from datetime import date, timedelta
from math import ceil
from typing import Literal

from sqlalchemy import asc, desc, func, or_, select
from sqlalchemy.orm import Session

from app.core.constants import (
    CANONICAL_COUNTRIES,
    CANONICAL_STATUSES,
    COUNTRY_ALIASES,
    COUNTRY_BUCKETS,
    STATUS_ALIASES,
    STATUS_BUCKETS,
)
from app.models.device import Device
from app.models.quality import DataQualityIssue

WarrantyState = Literal["expired", "expiring_soon", "active", "unknown"]

SORT_COLUMN_MAP = {
    "asset_tag": Device.asset_tag,
    "device_type": Device.device_type,
    "manufacturer": Device.manufacturer,
    "model": Device.model,
    "status": Device.status,
    "assigned_to": Device.assigned_to,
    "country": Device.country,
    "purchase_date": Device.purchase_date,
    "warranty_end": Device.warranty_end,
    "cost": Device.cost,
    "updated_at": Device.updated_at,
}


def compute_warranty_state(warranty_end_parsed: date | None, today: date | None = None) -> WarrantyState:
    if warranty_end_parsed is None:
        return "unknown"
    ref = today or date.today()
    if warranty_end_parsed < ref:
        return "expired"
    if warranty_end_parsed <= ref + timedelta(days=90):
        return "expiring_soon"
    return "active"


def list_devices(
    db: Session,
    *,
    search: str | None = None,
    country: str | None = None,
    status: str | None = None,
    device_type: str | None = None,
    warranty_state: str | None = None,
    has_open_issues: bool | None = None,
    sort_by: str = "asset_tag",
    sort_order: str = "asc",
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[Device], int, int]:
    stmt = select(Device)

    if search and search.strip():
        term = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Device.asset_tag.ilike(term),
                Device.serial_number.ilike(term),
                Device.manufacturer.ilike(term),
                Device.model.ilike(term),
                Device.assigned_to.ilike(term),
                Device.country.ilike(term),
            )
        )

    if country and country.strip():
        country_bucket = COUNTRY_ALIASES.get(country.strip().lower(), country.strip())
        country_variants = COUNTRY_BUCKETS.get(country_bucket)
        if country_variants:
            # Group raw spellings ("DE", "Espana", "france") into the canonical country bucket.
            stmt = stmt.where(func.lower(Device.country).in_(country_variants))
        else:
            stmt = stmt.where(Device.country == country.strip())

    if status and status.strip():
        bucket = normalize_status_bucket(status.strip())
        variants = STATUS_BUCKETS.get(bucket)
        if variants:
            # Group all raw spellings ("Under repair", "in-use", ...) into the canonical bucket.
            stmt = stmt.where(func.lower(Device.status).in_(variants))
        else:
            stmt = stmt.where(Device.status == status.strip())

    if device_type and device_type.strip():
        stmt = stmt.where(Device.device_type == device_type.strip())

    today = date.today()
    if warranty_state == "expired":
        stmt = stmt.where(Device.warranty_end_parsed.is_not(None), Device.warranty_end_parsed < today)
    elif warranty_state == "expiring_soon":
        stmt = stmt.where(
            Device.warranty_end_parsed.is_not(None),
            Device.warranty_end_parsed >= today,
            Device.warranty_end_parsed <= today + timedelta(days=90),
        )
    elif warranty_state == "active":
        stmt = stmt.where(
            Device.warranty_end_parsed.is_not(None),
            Device.warranty_end_parsed > today + timedelta(days=90),
        )
    elif warranty_state == "missing_or_invalid":
        stmt = stmt.where(Device.warranty_end_parsed.is_(None))
    elif warranty_state == "invalid_relationship":
        invalid_rel_tags = select(DataQualityIssue.asset_tag).where(
            DataQualityIssue.issue_type == "warranty_before_purchase",
            DataQualityIssue.resolution_status == "open",
        )
        stmt = stmt.where(Device.asset_tag.in_(invalid_rel_tags))

    if has_open_issues is True:
        issue_tags = select(DataQualityIssue.asset_tag).where(DataQualityIssue.resolution_status == "open")
        stmt = stmt.where(Device.asset_tag.in_(issue_tags))
    elif has_open_issues is False:
        issue_tags = select(DataQualityIssue.asset_tag).where(DataQualityIssue.resolution_status == "open")
        stmt = stmt.where(~Device.asset_tag.in_(issue_tags))

    count_stmt = select(func.count()).select_from(stmt.subquery())
    total_items = int(db.scalar(count_stmt) or 0)
    total_pages = max(1, ceil(total_items / page_size)) if total_items else 1

    sort_col = SORT_COLUMN_MAP.get(sort_by, Device.asset_tag)
    order_expr = desc(sort_col) if sort_order.lower() == "desc" else asc(sort_col)
    stmt = stmt.order_by(order_expr, asc(Device.asset_tag))
    stmt = stmt.offset((page - 1) * page_size).limit(page_size)

    devices = list(db.scalars(stmt).all())
    return devices, total_items, total_pages


def get_open_issue_counts_by_tag(db: Session, asset_tags: list[str]) -> dict[str, int]:
    if not asset_tags:
        return {}
    rows = db.execute(
        select(DataQualityIssue.asset_tag, func.count(DataQualityIssue.id))
        .where(
            DataQualityIssue.asset_tag.in_(asset_tags),
            DataQualityIssue.resolution_status == "open",
        )
        .group_by(DataQualityIssue.asset_tag)
    ).all()
    return {tag: int(cnt) for tag, cnt in rows}


def get_filter_options(db: Session) -> tuple[list[str], list[str], list[str]]:
    raw_countries = {raw.strip() for raw in db.scalars(select(Device.country).distinct()).all() if raw and raw.strip()}
    canonical_countries = {COUNTRY_ALIASES.get(raw.lower(), raw) for raw in raw_countries}
    countries = [c for c in CANONICAL_COUNTRIES if c in canonical_countries]
    countries.extend(sorted(canonical_countries - set(CANONICAL_COUNTRIES)))
    raw_statuses = {raw.strip() for raw in db.scalars(select(Device.status).distinct()).all() if raw and raw.strip()}
    canonical = {normalize_status_bucket(raw) for raw in raw_statuses}
    statuses = [s for s in CANONICAL_STATUSES if s in canonical]
    statuses.extend(sorted(canonical - set(CANONICAL_STATUSES)))
    device_types = sorted(set(db.scalars(select(Device.device_type).distinct()).all()))
    return countries, statuses, device_types


def normalize_status_bucket(raw_status: str) -> str:
    return STATUS_ALIASES.get(raw_status.strip().lower(), raw_status.strip())
