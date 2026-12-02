"""Device query, update, and dashboard aggregation service."""

from collections import Counter
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.constants import COUNTRY_ALIASES
from app.core.errors import NotFoundError, ValidationAppError
from app.models.device import Device
from app.models.quality import AISuggestion, DataQualityIssue
from app.repositories.device_repo import (
    compute_warranty_state,
    get_filter_options,
    get_open_issue_counts_by_tag,
    list_devices,
    normalize_status_bucket,
)
from app.schemas.device import (
    CountItem,
    DashboardSummaryResponse,
    DeviceFilterOptions,
    DeviceListResponse,
    DeviceResponse,
    DeviceUpdateRequest,
    PaginationMeta,
)
from app.services.audit import record_audit_event
from app.services.csv_import import parse_flexible_date, parse_strict_iso_date
from app.services.data_quality import reconcile_data_quality_issues


def to_device_response(device: Device, open_issue_count: int = 0) -> DeviceResponse:
    return DeviceResponse(
        asset_tag=device.asset_tag,
        serial_number=device.serial_number,
        device_type=device.device_type,
        manufacturer=device.manufacturer,
        model=device.model,
        status=device.status,
        assigned_to=device.assigned_to,
        country=device.country,
        purchase_date=device.purchase_date,
        warranty_end=device.warranty_end,
        cost=device.cost,
        created_at=device.created_at,
        updated_at=device.updated_at,
        open_issue_count=open_issue_count,
        warranty_state=compute_warranty_state(device.warranty_end_parsed),
    )


def get_paginated_devices(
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
) -> DeviceListResponse:
    devices, total_items, total_pages = list_devices(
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
    issue_counts = get_open_issue_counts_by_tag(db, [d.asset_tag for d in devices])
    items = [to_device_response(d, issue_counts.get(d.asset_tag, 0)) for d in devices]
    return DeviceListResponse(
        items=items,
        pagination=PaginationMeta(
            page=page,
            page_size=page_size,
            total_items=total_items,
            total_pages=total_pages,
        ),
    )


def get_device_or_404(db: Session, asset_tag: str) -> Device:
    device = db.scalar(select(Device).where(Device.asset_tag == asset_tag))
    if device is None:
        raise NotFoundError("Device", asset_tag)
    return device


def get_device_detail(db: Session, asset_tag: str) -> DeviceResponse:
    device = get_device_or_404(db, asset_tag)
    counts = get_open_issue_counts_by_tag(db, [asset_tag])
    return to_device_response(device, counts.get(asset_tag, 0))


def apply_device_update(
    db: Session,
    asset_tag: str,
    payload: DeviceUpdateRequest,
    *,
    actor: str = "IT Asset Manager",
    source_action: str = "device_updated",
) -> tuple[Device, dict[str, dict[str, object]]]:
    """Validate and apply updates to a Device, returning changed fields dictionary."""
    device = get_device_or_404(db, asset_tag)
    updates = payload.model_dump(exclude_unset=True)

    # Validate date ordering whenever purchase_date or warranty_end is being changed
    date_changed = "purchase_date" in updates or "warranty_end" in updates
    eff_purchase_str = str(updates.get("purchase_date", device.purchase_date))
    eff_warranty_str = str(updates.get("warranty_end", device.warranty_end))

    if date_changed:
        eff_purchase = parse_flexible_date(eff_purchase_str)
        eff_warranty = parse_flexible_date(eff_warranty_str)
        if eff_purchase and eff_warranty and eff_warranty < eff_purchase:
            raise ValidationAppError(
                "Warranty end date cannot be earlier than purchase date.",
                details={"purchase_date": eff_purchase_str, "warranty_end": eff_warranty_str},
            )

    changed: dict[str, dict[str, object]] = {}
    for field_name, new_val in updates.items():
        old_val = getattr(device, field_name)
        if old_val != new_val:
            changed[field_name] = {"old": old_val, "new": new_val}
            setattr(device, field_name, new_val)

    if "purchase_date" in updates:
        device.purchase_date_parsed = parse_strict_iso_date(device.purchase_date)
    if "warranty_end" in updates:
        device.warranty_end_parsed = parse_strict_iso_date(device.warranty_end)

    if changed:
        record_audit_event(
            db,
            action=source_action,
            asset_tag=device.asset_tag,
            actor=actor,
            details={"changes": changed},
        )
        # Mark any pending AI suggestions on changed fields as stale unless applied by AI approval
        if source_action == "device_updated":
            pending = db.scalars(
                select(AISuggestion).where(
                    AISuggestion.asset_tag == device.asset_tag,
                    AISuggestion.field_name.in_(list(changed.keys())),
                    AISuggestion.review_status == "pending",
                )
            ).all()
            for sug in pending:
                sug.review_status = "stale"

    db.commit()
    reconcile_data_quality_issues(db)
    db.refresh(device)
    return device, changed


def get_device_filters(db: Session) -> DeviceFilterOptions:
    countries, statuses, device_types = get_filter_options(db)
    return DeviceFilterOptions(countries=countries, statuses=statuses, device_types=device_types)


def get_dashboard_summary(db: Session) -> DashboardSummaryResponse:
    devices = list(db.scalars(select(Device)).all())
    total_assets = len(devices)

    status_counter: Counter[str] = Counter()
    country_counter: Counter[str] = Counter()

    today = date.today()
    soon_cutoff = today + timedelta(days=90)
    warranty_expired = 0
    warranty_soon = 0

    for dev in devices:
        norm_status = normalize_status_bucket(dev.status)
        status_counter[norm_status] += 1

        norm_country = COUNTRY_ALIASES.get(dev.country.strip().lower(), dev.country.strip())
        country_counter[norm_country] += 1

        if dev.warranty_end_parsed is not None:
            if dev.warranty_end_parsed < today:
                warranty_expired += 1
            elif dev.warranty_end_parsed <= soon_cutoff:
                warranty_soon += 1

    open_issues = list(
        db.scalars(select(DataQualityIssue).where(DataQualityIssue.resolution_status == "open")).all()
    )
    devices_with_issues = len({issue.asset_tag for issue in open_issues})
    issue_type_counter = Counter(issue.issue_type for issue in open_issues)

    pending_suggestions = int(
        db.scalar(
            select(func.count(AISuggestion.id)).where(AISuggestion.review_status == "pending")
        )
        or 0
    )

    recent_devices = list(
        db.scalars(select(Device).order_by(Device.updated_at.desc(), Device.asset_tag.asc()).limit(6)).all()
    )
    recent_counts = get_open_issue_counts_by_tag(db, [d.asset_tag for d in recent_devices])

    return DashboardSummaryResponse(
        total_assets=total_assets,
        in_use_count=status_counter.get("In Use", 0),
        in_stock_count=status_counter.get("In Stock", 0),
        in_repair_count=status_counter.get("In Repair", 0),
        retired_count=status_counter.get("Retired", 0),
        devices_with_issues_count=devices_with_issues,
        open_issues_count=len(open_issues),
        pending_suggestions_count=pending_suggestions,
        warranty_expired_count=warranty_expired,
        warranty_expiring_90d_count=warranty_soon,
        status_breakdown=[
            CountItem(label=k, count=v) for k, v in status_counter.most_common()
        ],
        country_breakdown=[
            CountItem(label=k, count=v) for k, v in country_counter.most_common()
        ],
        issue_type_breakdown=[
            CountItem(label=k, count=v) for k, v in issue_type_counter.most_common()
        ],
        recent_updates=[
            to_device_response(d, recent_counts.get(d.asset_tag, 0)) for d in recent_devices
        ],
    )
