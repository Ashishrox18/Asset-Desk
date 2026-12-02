"""Idempotent CSV device import service."""

import csv
import logging
import re
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.device import Device
from app.services.audit import record_audit_event

logger = logging.getLogger("asset_desk.import")

ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
EXPECTED_COLUMNS = {
    "asset_tag",
    "serial_number",
    "device_type",
    "manufacturer",
    "model",
    "status",
    "assigned_to",
    "country",
    "purchase_date",
    "warranty_end",
    "cost",
}


@dataclass(slots=True)
class ImportSummary:
    total_rows: int
    imported_count: int
    skipped_existing_count: int
    error_count: int


def parse_strict_iso_date(value: str | None) -> date | None:
    """Parse YYYY-MM-DD strictly; return None for slash dates or invalid strings."""
    if not value:
        return None
    cleaned = value.strip()
    if not ISO_DATE_RE.match(cleaned):
        return None
    try:
        return datetime.strptime(cleaned, "%Y-%m-%d").date()
    except ValueError:
        return None


def parse_flexible_date(value: str | None) -> date | None:
    """Parse YYYY-MM-DD or DD/MM/YYYY cleanly for temporal comparisons."""
    if not value:
        return None
    cleaned = value.strip()
    iso = parse_strict_iso_date(cleaned)
    if iso:
        return iso
    for fmt in ("%d/%m/%Y", "%m/%d/%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(cleaned, fmt).date()
        except ValueError:
            continue
    return None


def _parse_cost(raw_cost: str | None) -> float | None:
    if raw_cost is None:
        return None
    cleaned = raw_cost.strip()
    if not cleaned:
        return None
    try:
        return float(cleaned)
    except ValueError:
        return None


def import_devices_from_csv(db: Session, csv_path: Path) -> ImportSummary:
    """Import devices from CSV idempotently, preserving raw dirty values for DQ inspection."""
    if not csv_path.exists():
        logger.warning("CSV dataset file not found at %s; skipping import.", csv_path)
        return ImportSummary(total_rows=0, imported_count=0, skipped_existing_count=0, error_count=0)

    existing_tags = set(db.scalars(select(Device.asset_tag)).all())

    imported = 0
    skipped = 0
    errors = 0
    total = 0

    try:
        with csv_path.open("r", encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle)
            fieldnames = set(reader.fieldnames or [])
            missing_cols = EXPECTED_COLUMNS - fieldnames
            if missing_cols:
                raise ValueError(f"CSV missing required columns: {sorted(missing_cols)}")

            for row in reader:
                total += 1
                asset_tag = (row.get("asset_tag") or "").strip()
                if not asset_tag:
                    errors += 1
                    continue

                if asset_tag in existing_tags:
                    skipped += 1
                    continue

                serial_raw = (row.get("serial_number") or "").strip()
                assigned_raw = (row.get("assigned_to") or "").strip()
                purchase_raw = (row.get("purchase_date") or "").strip()
                warranty_raw = (row.get("warranty_end") or "").strip()

                device = Device(
                    asset_tag=asset_tag,
                    serial_number=serial_raw or None,
                    device_type=(row.get("device_type") or "").strip(),
                    manufacturer=(row.get("manufacturer") or "").strip(),
                    model=(row.get("model") or "").strip(),
                    status=(row.get("status") or "").strip(),
                    assigned_to=assigned_raw or None,
                    country=(row.get("country") or "").strip(),
                    purchase_date=purchase_raw,
                    warranty_end=warranty_raw,
                    purchase_date_parsed=parse_strict_iso_date(purchase_raw),
                    warranty_end_parsed=parse_strict_iso_date(warranty_raw),
                    cost=_parse_cost(row.get("cost")),
                )
                db.add(device)
                existing_tags.add(asset_tag)
                imported += 1

        if imported > 0:
            record_audit_event(
                db,
                action="import_completed",
                actor="system",
                details={
                    "source_file": csv_path.name,
                    "total_rows": total,
                    "imported_count": imported,
                    "skipped_existing_count": skipped,
                    "error_count": errors,
                },
            )

        db.commit()
    except Exception:
        db.rollback()
        logger.exception("Failed during idempotent CSV device import.")
        raise

    logger.info(
        "CSV import finished: total=%s imported=%s skipped=%s errors=%s",
        total,
        imported,
        skipped,
        errors,
    )
    return ImportSummary(
        total_rows=total,
        imported_count=imported,
        skipped_existing_count=skipped,
        error_count=errors,
    )
