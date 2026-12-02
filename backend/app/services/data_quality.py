"""Deterministic data-quality validation rules engine."""

from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.constants import (
    CANONICAL_COUNTRIES,
    CANONICAL_DEVICE_TYPES,
    CANONICAL_MANUFACTURERS,
    CANONICAL_STATUSES,
    COUNTRY_ALIASES,
    MANUFACTURER_ALIASES,
    STATUS_ALIASES,
)
from app.core.errors import NotFoundError
from app.models.device import Device
from app.models.quality import DataQualityIssue
from app.schemas.quality import DataQualityIssueResponse, IssueGroupSummary, IssueListResponse
from app.services.audit import record_audit_event
from app.services.csv_import import parse_flexible_date, parse_strict_iso_date


@dataclass(slots=True)
class DetectedIssue:
    asset_tag: str
    field_name: str
    issue_type: str
    severity: str
    original_value: str | None
    explanation: str
    suggested_correction: str | None

    @property
    def issue_key(self) -> str:
        return f"{self.asset_tag}:{self.field_name}:{self.issue_type}"


def _norm_str(val: str | None) -> str:
    return (val or "").strip()


def evaluate_all_devices(devices: list[Device]) -> list[DetectedIssue]:
    """Run deterministic rule checks across all devices and return detected findings."""
    findings: list[DetectedIssue] = []

    serial_owners: dict[str, list[str]] = defaultdict(list)
    for dev in devices:
        serial = _norm_str(dev.serial_number).upper()
        if serial:
            serial_owners[serial].append(dev.asset_tag)

    for dev in devices:
        # 1. Missing or duplicate serial_number
        serial = _norm_str(dev.serial_number)
        if not serial:
            findings.append(
                DetectedIssue(
                    asset_tag=dev.asset_tag,
                    field_name="serial_number",
                    issue_type="missing_serial_number",
                    severity="high",
                    original_value=None,
                    explanation=(
                        "Hardware record is missing a manufacturer serial number for tracking and warranty claims."
                    ),
                    suggested_correction=None,
                )
            )
        else:
            peers = [t for t in serial_owners.get(serial.upper(), []) if t != dev.asset_tag]
            if peers:
                findings.append(
                    DetectedIssue(
                        asset_tag=dev.asset_tag,
                        field_name="serial_number",
                        issue_type="duplicate_serial_number",
                        severity="critical",
                        original_value=serial,
                        explanation=f"Serial number '{serial}' duplicates asset(s): {', '.join(sorted(peers))}.",
                        suggested_correction=None,
                    )
                )

        # 2. Inconsistent status
        raw_status = _norm_str(dev.status)
        canonical_status = STATUS_ALIASES.get(raw_status.lower(), raw_status)
        if raw_status not in CANONICAL_STATUSES:
            findings.append(
                DetectedIssue(
                    asset_tag=dev.asset_tag,
                    field_name="status",
                    issue_type="inconsistent_status",
                    severity="medium",
                    original_value=raw_status or None,
                    explanation=(
                        f"Status '{raw_status}' does not match standard lifecycle values "
                        f"({', '.join(CANONICAL_STATUSES)})."
                    ),
                    suggested_correction=canonical_status if canonical_status in CANONICAL_STATUSES else None,
                )
            )

        # 3. Assigned user checks (missing for In Use; unexpected for In Stock / Retired)
        assigned = _norm_str(dev.assigned_to)
        if canonical_status == "In Use" and not assigned:
            findings.append(
                DetectedIssue(
                    asset_tag=dev.asset_tag,
                    field_name="assigned_to",
                    issue_type="missing_assigned_user",
                    severity="high",
                    original_value=None,
                    explanation="Device status is 'In Use' but no assigned employee is recorded.",
                    suggested_correction=None,
                )
            )
        elif canonical_status in {"In Stock", "Retired"} and assigned:
            findings.append(
                DetectedIssue(
                    asset_tag=dev.asset_tag,
                    field_name="assigned_to",
                    issue_type="unexpected_assigned_user",
                    severity="medium",
                    original_value=assigned,
                    explanation=f"Device status is '{canonical_status}' yet remains assigned to '{assigned}'.",
                    suggested_correction="",
                )
            )

        # 4. Inconsistent country
        raw_country = _norm_str(dev.country)
        if raw_country not in CANONICAL_COUNTRIES:
            suggested_country = COUNTRY_ALIASES.get(raw_country.lower())
            findings.append(
                DetectedIssue(
                    asset_tag=dev.asset_tag,
                    field_name="country",
                    issue_type="inconsistent_country",
                    severity="medium",
                    original_value=raw_country or None,
                    explanation=(
                        f"Country value '{raw_country}' uses an alias or non-standard casing "
                        "instead of canonical country names."
                    ),
                    suggested_correction=suggested_country,
                )
            )

        # 5. Inconsistent manufacturer
        raw_mfg = _norm_str(dev.manufacturer)
        if raw_mfg not in CANONICAL_MANUFACTURERS:
            suggested_mfg = MANUFACTURER_ALIASES.get(raw_mfg.lower())
            findings.append(
                DetectedIssue(
                    asset_tag=dev.asset_tag,
                    field_name="manufacturer",
                    issue_type="inconsistent_manufacturer",
                    severity="low",
                    original_value=raw_mfg or None,
                    explanation=(
                        f"Manufacturer '{raw_mfg}' varies from canonical vendor naming "
                        f"({', '.join(CANONICAL_MANUFACTURERS)})."
                    ),
                    suggested_correction=suggested_mfg,
                )
            )

        # 6. Invalid device_type
        raw_type = _norm_str(dev.device_type)
        if raw_type not in CANONICAL_DEVICE_TYPES:
            norm_type = raw_type.lower()
            findings.append(
                DetectedIssue(
                    asset_tag=dev.asset_tag,
                    field_name="device_type",
                    issue_type="invalid_device_type",
                    severity="medium",
                    original_value=raw_type or None,
                    explanation=(
                        f"Device type '{raw_type}' is not in canonical types ({', '.join(CANONICAL_DEVICE_TYPES)})."
                    ),
                    suggested_correction=norm_type if norm_type in CANONICAL_DEVICE_TYPES else None,
                )
            )

        # 7. Date format validation (strict YYYY-MM-DD)
        p_iso = parse_strict_iso_date(dev.purchase_date)
        p_flex = parse_flexible_date(dev.purchase_date)
        if p_iso is None:
            findings.append(
                DetectedIssue(
                    asset_tag=dev.asset_tag,
                    field_name="purchase_date",
                    issue_type="invalid_date_format",
                    severity="high",
                    original_value=dev.purchase_date,
                    explanation=f"Purchase date '{dev.purchase_date}' is not in standard ISO YYYY-MM-DD format.",
                    suggested_correction=p_flex.isoformat() if p_flex else None,
                )
            )

        w_iso = parse_strict_iso_date(dev.warranty_end)
        w_flex = parse_flexible_date(dev.warranty_end)
        if w_iso is None:
            findings.append(
                DetectedIssue(
                    asset_tag=dev.asset_tag,
                    field_name="warranty_end",
                    issue_type="invalid_date_format",
                    severity="high",
                    original_value=dev.warranty_end,
                    explanation=f"Warranty end date '{dev.warranty_end}' is not in standard ISO YYYY-MM-DD format.",
                    suggested_correction=w_flex.isoformat() if w_flex else None,
                )
            )

        # 8. Warranty end date before purchase date
        if p_flex and w_flex and w_flex < p_flex:
            years = 3 if dev.device_type.lower() in {"laptop", "monitor"} else 2
            try:
                est_warranty = p_flex.replace(year=p_flex.year + years)
            except ValueError:
                est_warranty = p_flex + timedelta(days=365 * years)
            findings.append(
                DetectedIssue(
                    asset_tag=dev.asset_tag,
                    field_name="warranty_end",
                    issue_type="warranty_before_purchase",
                    severity="critical",
                    original_value=dev.warranty_end,
                    explanation=(f"Warranty end ({dev.warranty_end}) precedes purchase date ({dev.purchase_date})."),
                    suggested_correction=est_warranty.isoformat(),
                )
            )

        # 9. Missing or non-positive cost
        if dev.cost is None or dev.cost <= 0:
            suggested_cost = str(int(abs(dev.cost))) if (dev.cost is not None and dev.cost < 0) else None
            findings.append(
                DetectedIssue(
                    asset_tag=dev.asset_tag,
                    field_name="cost",
                    issue_type="invalid_cost",
                    severity="high",
                    original_value=None if dev.cost is None else str(dev.cost),
                    explanation=(
                        "Device cost is missing."
                        if dev.cost is None
                        else f"Device cost ({dev.cost}) must be greater than zero."
                    ),
                    suggested_correction=suggested_cost,
                )
            )

    return findings


def reconcile_data_quality_issues(db: Session) -> dict[str, int]:
    """Run rule evaluation and idempotently synchronize data_quality_issues."""
    devices = list(db.scalars(select(Device).order_by(Device.asset_tag)).all())
    detected = evaluate_all_devices(devices)
    detected_by_key = {item.issue_key: item for item in detected}

    existing_issues = list(db.scalars(select(DataQualityIssue)).all())
    existing_by_key = {issue.issue_key: issue for issue in existing_issues}

    created = 0
    resolved = 0
    reopened = 0

    for key, finding in detected_by_key.items():
        current = existing_by_key.get(key)
        if current is None:
            db.add(
                DataQualityIssue(
                    issue_key=key,
                    asset_tag=finding.asset_tag,
                    field_name=finding.field_name,
                    issue_type=finding.issue_type,
                    severity=finding.severity,
                    original_value=finding.original_value,
                    explanation=finding.explanation,
                    suggested_correction=finding.suggested_correction,
                    resolution_status="open",
                )
            )
            created += 1
        else:
            # Update explanation/suggestion in case peer duplicates changed
            current.explanation = finding.explanation
            current.suggested_correction = finding.suggested_correction
            current.severity = finding.severity
            if current.resolution_status == "resolved":
                current.original_value = finding.original_value
                current.resolution_status = "open"
                reopened += 1
            elif current.original_value != finding.original_value:
                current.original_value = finding.original_value
                if current.resolution_status in {"rejected", "approved"}:
                    current.resolution_status = "open"
                    reopened += 1

    # Any open issue whose key is no longer detected has been fixed!
    for key, current in existing_by_key.items():
        if key not in detected_by_key and current.resolution_status == "open":
            current.resolution_status = "resolved"
            resolved += 1

    db.commit()
    return {
        "total_detected": len(detected),
        "created": created,
        "resolved": resolved,
        "reopened": reopened,
    }


def list_quality_issues(
    db: Session,
    *,
    resolution_status: str | None = "open",
    severity: str | None = None,
    issue_type: str | None = None,
    asset_tag: str | None = None,
) -> IssueListResponse:
    stmt = select(DataQualityIssue)
    if resolution_status and resolution_status != "all":
        stmt = stmt.where(DataQualityIssue.resolution_status == resolution_status)
    if severity:
        stmt = stmt.where(DataQualityIssue.severity == severity)
    if issue_type:
        stmt = stmt.where(DataQualityIssue.issue_type == issue_type)
    if asset_tag:
        stmt = stmt.where(DataQualityIssue.asset_tag == asset_tag)

    stmt = stmt.order_by(DataQualityIssue.asset_tag.asc(), DataQualityIssue.field_name.asc())
    items = list(db.scalars(stmt).all())

    type_counts: Counter[tuple[str, str]] = Counter()
    sev_counts: Counter[str] = Counter()
    for item in items:
        type_counts[(item.issue_type, item.severity)] += 1
        sev_counts[item.severity] += 1

    grouped_by_type = [
        IssueGroupSummary(issue_type=itype, severity=sev, count=cnt)
        for (itype, sev), cnt in type_counts.most_common()
    ]
    grouped_by_severity = [
        {"severity": sev, "count": sev_counts.get(sev, 0)}
        for sev in ("critical", "high", "medium", "low")
        if sev_counts.get(sev, 0) > 0
    ]

    return IssueListResponse(
        items=[DataQualityIssueResponse.model_validate(item) for item in items],
        total=len(items),
        grouped_by_type=grouped_by_type,
        grouped_by_severity=grouped_by_severity,
    )


def resolve_issue_manually(
    db: Session,
    issue_id: str,
    resolution_status: str = "resolved",
    actor: str = "IT Asset Manager",
) -> DataQualityIssue:
    issue = db.scalar(select(DataQualityIssue).where(DataQualityIssue.id == issue_id))
    if issue is None:
        raise NotFoundError("DataQualityIssue", issue_id)
    issue.resolution_status = resolution_status
    record_audit_event(
        db,
        action="issue_resolved",
        asset_tag=issue.asset_tag,
        actor=actor,
        details={
            "issue_id": issue.id,
            "issue_type": issue.issue_type,
            "resolution_status": resolution_status,
        },
    )
    db.commit()
    db.refresh(issue)
    return issue
