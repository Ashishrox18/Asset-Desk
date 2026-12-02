"""Validated read/proposal tools for Asset Operations Copilot (zero raw SQL, zero direct device writes)."""

from datetime import date, timedelta
from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.constants import (
    CANONICAL_COUNTRIES,
    CANONICAL_DEVICE_TYPES,
    CANONICAL_STATUSES,
    COUNTRY_ALIASES,
    STATUS_ALIASES,
)
from app.core.errors import AppError, NotFoundError
from app.models.device import Device
from app.models.quality import AISuggestion, DataQualityIssue
from app.schemas.copilot import (
    CopilotActionLink,
    CopilotMetric,
    ToolName,
)
from app.schemas.quality import (
    GenerateSuggestionsRequest,
)
from app.services.data_quality import list_quality_issues
from app.services.device_service import (
    get_dashboard_summary,
    get_device_detail,
    get_paginated_devices,
)
from app.services.suggestion_service import generate_ai_suggestions


class EmptyArgs(BaseModel):
    pass


class SearchDevicesArgs(BaseModel):
    search: str | None = Field(default=None, max_length=120)
    country: str | None = Field(default=None, max_length=64)
    status: str | None = Field(default=None, max_length=32)
    device_type: Literal["laptop", "phone", "monitor", "tablet"] | None = None
    warranty_state: (
        Literal["expired", "expiring_soon", "active", "missing_or_invalid", "invalid_relationship"] | None
    ) = None
    has_open_issues: bool | None = None
    limit: int = Field(default=10, ge=1, le=25)


class AssetTagArgs(BaseModel):
    asset_tag: str = Field(..., min_length=2, max_length=32)


class QualityIssuesArgs(BaseModel):
    issue_type: str | None = Field(default=None, max_length=64)
    severity: Literal["critical", "high", "medium", "low"] | None = None
    resolution_status: Literal["open", "approved", "rejected", "resolved", "all"] = "open"
    asset_tag: str | None = Field(default=None, max_length=32)
    limit: int = Field(default=10, ge=1, le=25)


class WarrantyArgs(BaseModel):
    warranty_state: Literal["expired", "expiring_soon", "active", "missing_or_invalid", "invalid_relationship"] = (
        "expiring_soon"
    )
    device_type: Literal["laptop", "phone", "monitor", "tablet"] | None = None
    country: str | None = Field(default=None, max_length=64)
    limit: int = Field(default=10, ge=1, le=25)


class CreateSuggestionArgs(BaseModel):
    asset_tags: list[str] = Field(default_factory=list, max_length=10)
    issue_type: str | None = Field(default=None, max_length=64)
    limit: int = Field(default=5, ge=1, le=10)


def get_data_quality_command_summary(db: Session) -> dict[str, int]:
    """Return real DB metrics for the Data Quality Command Center."""
    issues = list(db.scalars(select(DataQualityIssue)).all())
    open_issues = [i for i in issues if i.resolution_status == "open"]
    pending_suggestions = int(
        db.scalar(select(func.count(AISuggestion.id)).where(AISuggestion.review_status == "pending")) or 0
    )
    return {
        "total_open": len(open_issues),
        "critical_open": sum(1 for i in open_issues if i.severity == "critical"),
        "duplicate_serial_number": sum(1 for i in open_issues if i.issue_type == "duplicate_serial_number"),
        "missing_serial_number": sum(1 for i in open_issues if i.issue_type == "missing_serial_number"),
        "inconsistent_country": sum(1 for i in open_issues if i.issue_type == "inconsistent_country"),
        "warranty_before_purchase": sum(1 for i in open_issues if i.issue_type == "warranty_before_purchase"),
        "resolved_count": sum(1 for i in issues if i.resolution_status == "resolved"),
        "approved_count": sum(1 for i in issues if i.resolution_status == "approved"),
        "rejected_count": sum(1 for i in issues if i.resolution_status == "rejected"),
        "awaiting_review": pending_suggestions,
    }


def get_warranty_overview(db: Session) -> dict[str, int]:
    """Return real DB warranty lifecycle and anomaly counts."""
    devices = list(db.scalars(select(Device)).all())
    today = date.today()
    soon_cutoff = today + timedelta(days=90)

    expired = 0
    expiring_soon = 0
    healthy = 0
    missing_or_invalid_date = 0

    for dev in devices:
        if dev.warranty_end_parsed is None:
            missing_or_invalid_date += 1
        elif dev.warranty_end_parsed < today:
            expired += 1
        elif dev.warranty_end_parsed <= soon_cutoff:
            expiring_soon += 1
        else:
            healthy += 1

    invalid_rel = int(
        db.scalar(
            select(func.count(DataQualityIssue.id)).where(
                DataQualityIssue.issue_type == "warranty_before_purchase",
                DataQualityIssue.resolution_status == "open",
            )
        )
        or 0
    )
    return {
        "expired": expired,
        "expiring_soon": expiring_soon,
        "healthy": healthy,
        "missing_or_invalid_date": missing_or_invalid_date,
        "invalid_relationship": invalid_rel,
    }


def _normalize_country_filter(raw: str | None) -> str | None:
    if not raw or not raw.strip():
        return None
    cleaned = raw.strip()
    if cleaned in CANONICAL_COUNTRIES:
        return cleaned
    return COUNTRY_ALIASES.get(cleaned.lower(), cleaned)


def _normalize_status_filter(raw: str | None) -> str | None:
    if not raw or not raw.strip():
        return None
    cleaned = raw.strip()
    if cleaned in CANONICAL_STATUSES:
        return cleaned
    return STATUS_ALIASES.get(cleaned.lower(), cleaned)


async def execute_copilot_tool(
    db: Session,
    *,
    tool: ToolName,
    raw_arguments: dict[str, Any],
    settings: Settings,
) -> dict[str, Any]:
    """Validate arguments strictly with Pydantic and execute the corresponding safe backend tool."""
    try:
        if tool == "get_asset_summary":
            EmptyArgs.model_validate(raw_arguments)
            summary = get_dashboard_summary(db)
            top_countries = ", ".join(f"{c.label} ({c.count})" for c in summary.country_breakdown[:4])
            return {
                "answer": (
                    f"Asset Desk currently tracks {summary.total_assets} devices: "
                    f"{summary.in_use_count} In Use, {summary.in_stock_count} In Stock, "
                    f"{summary.in_repair_count} In Repair, and {summary.retired_count} Retired. "
                    f"Top regions: {top_countries}. "
                    f"{summary.open_issues_count} open data-quality issues affect "
                    f"{summary.devices_with_issues_count} devices."
                ),
                "applied_filters": {},
                "data_source": "devices + data_quality_issues tables",
                "metrics": [
                    CopilotMetric(label="Total Assets", value=summary.total_assets),
                    CopilotMetric(label="In Use", value=summary.in_use_count),
                    CopilotMetric(label="In Repair", value=summary.in_repair_count),
                    CopilotMetric(label="Open DQ Issues", value=summary.open_issues_count),
                ],
                "devices": summary.recent_updates[:5],
                "issues": [],
                "suggestions": [],
                "actions": [
                    CopilotActionLink(
                        label="Open Devices Catalog",
                        action_type="navigate_section",
                        target="devices",
                    ),
                    CopilotActionLink(
                        label="Open Data Quality Command Center",
                        action_type="navigate_section",
                        target="data-quality",
                    ),
                ],
                "total_matching": summary.total_assets,
            }

        if tool == "search_devices":
            search_args = SearchDevicesArgs.model_validate(raw_arguments)
            country = _normalize_country_filter(search_args.country)
            status = _normalize_status_filter(search_args.status)
            search_res = get_paginated_devices(
                db,
                search=search_args.search,
                country=country,
                status=status,
                device_type=search_args.device_type,
                warranty_state=search_args.warranty_state,
                has_open_issues=search_args.has_open_issues,
                page=1,
                page_size=search_args.limit,
            )
            filters = {
                k: v
                for k, v in {
                    "search": search_args.search,
                    "country": country,
                    "status": status,
                    "device_type": search_args.device_type,
                    "warranty_state": search_args.warranty_state,
                    "has_open_issues": search_args.has_open_issues,
                }.items()
                if v is not None
            }
            total = search_res.pagination.total_items
            if total == 0:
                answer = f"No devices matched the filters ({filters or 'none'})."
            else:
                tag_str = ", ".join(d.asset_tag for d in search_res.items[:5])
                answer = (
                    f"Found {total} matching device(s) in the database"
                    f"{f' (showing first {len(search_res.items)}: {tag_str})' if search_res.items else ''}."
                )
                if country:
                    answer += (
                        " Note: exact country match applied; additional records using country aliases "
                        "may appear under Data Quality."
                    )
            return {
                "answer": answer,
                "applied_filters": filters,
                "data_source": "devices table (parameterized ORM query)",
                "metrics": [CopilotMetric(label="Matching Devices", value=total)],
                "devices": search_res.items,
                "issues": [],
                "suggestions": [],
                "actions": [
                    CopilotActionLink(
                        label="Browse All in Devices",
                        action_type="navigate_section",
                        target="devices",
                    )
                ],
                "total_matching": total,
            }

        if tool in {"get_device_details", "explain_device_issue"}:
            tag_args = AssetTagArgs.model_validate(raw_arguments)
            tag = tag_args.asset_tag.strip().upper()
            try:
                dev = get_device_detail(db, tag)
            except NotFoundError:
                return {
                    "answer": f"Device '{tag}' was not found in the Asset Desk database.",
                    "applied_filters": {"asset_tag": tag},
                    "data_source": "devices table",
                    "metrics": [],
                    "devices": [],
                    "issues": [],
                    "suggestions": [],
                    "actions": [],
                    "total_matching": 0,
                }
            issue_res = list_quality_issues(db, resolution_status="all", asset_tag=tag)
            open_issues = [i for i in issue_res.items if i.resolution_status == "open"]
            if open_issues:
                reasons = "; ".join(f"{i.field_name}: {i.explanation}" for i in open_issues)
                answer = (
                    f"{dev.asset_tag} ({dev.manufacturer} {dev.model}, {dev.status}, {dev.country}) "
                    f"has {len(open_issues)} open data-quality issue(s): {reasons}"
                )
            else:
                answer = (
                    f"{dev.asset_tag} ({dev.manufacturer} {dev.model}, {dev.status}, {dev.country}) "
                    f"has 0 open data-quality issues. Warranty status: {dev.warranty_state} ({dev.warranty_end})."
                )
            actions = [
                CopilotActionLink(
                    label=f"Inspect {dev.asset_tag}",
                    action_type="open_device",
                    target=dev.asset_tag,
                )
            ]
            if open_issues:
                actions.append(
                    CopilotActionLink(
                        label=f"Generate AI Fix for {dev.asset_tag}",
                        action_type="generate_suggestions",
                        target=dev.asset_tag,
                    )
                )
            return {
                "answer": answer,
                "applied_filters": {"asset_tag": tag},
                "data_source": "devices + data_quality_issues tables",
                "metrics": [
                    CopilotMetric(label="Open Issues", value=len(open_issues)),
                    CopilotMetric(label="Warranty State", value=dev.warranty_state),
                ],
                "devices": [dev],
                "issues": issue_res.items,
                "suggestions": [],
                "actions": actions,
                "total_matching": 1,
            }

        if tool == "get_data_quality_summary":
            EmptyArgs.model_validate(raw_arguments)
            dq = get_data_quality_command_summary(db)
            issue_res = list_quality_issues(db, resolution_status="open")
            top_types = ", ".join(f"{g.issue_type} ({g.count})" for g in issue_res.grouped_by_type[:4])
            return {
                "answer": (
                    f"There are {dq['total_open']} open data-quality issues ({dq['critical_open']} critical). "
                    f"Top categories: {top_types or 'none'}. "
                    f"Priority recommendation: address {dq['duplicate_serial_number']} duplicate serial numbers "
                    f"and {dq['warranty_before_purchase']} invalid warranty dates first, then bulk-review "
                    f"normalization fixes ({dq['inconsistent_country']} countries)."
                ),
                "applied_filters": {"resolution_status": "open"},
                "data_source": "data_quality_issues + ai_suggestions tables",
                "metrics": [
                    CopilotMetric(label="Open Issues", value=dq["total_open"]),
                    CopilotMetric(label="Critical", value=dq["critical_open"]),
                    CopilotMetric(label="Duplicate Serials", value=dq["duplicate_serial_number"]),
                    CopilotMetric(label="Awaiting Review", value=dq["awaiting_review"]),
                ],
                "devices": [],
                "issues": issue_res.items[:6],
                "suggestions": [],
                "actions": [
                    CopilotActionLink(
                        label="Open Data Quality Command Center",
                        action_type="navigate_section",
                        target="data-quality",
                    )
                ],
                "total_matching": dq["total_open"],
            }

        if tool == "get_data_quality_issues":
            iq_args = QualityIssuesArgs.model_validate(raw_arguments)
            iq_res = list_quality_issues(
                db,
                resolution_status=iq_args.resolution_status,
                severity=iq_args.severity,
                issue_type=iq_args.issue_type,
                asset_tag=iq_args.asset_tag,
            )
            shown = iq_res.items[: iq_args.limit]
            tag_list = sorted({i.asset_tag for i in shown})
            if iq_res.total == 0:
                answer = "No data-quality issues matched those filters."
            else:
                answer = (
                    f"Found {iq_res.total} matching issue(s)"
                    f"{f' across assets such as {chr(44).join(tag_list[:5])}' if tag_list else ''}. "
                    "Review findings below or send eligible items to the AI approval queue."
                )
            return {
                "answer": answer,
                "applied_filters": {
                    k: v
                    for k, v in {
                        "issue_type": iq_args.issue_type,
                        "severity": iq_args.severity,
                        "resolution_status": iq_args.resolution_status,
                        "asset_tag": iq_args.asset_tag,
                    }.items()
                    if v is not None
                },
                "data_source": "data_quality_issues table",
                "metrics": [CopilotMetric(label="Matching Issues", value=iq_res.total)],
                "devices": [],
                "issues": shown,
                "suggestions": [],
                "actions": [
                    CopilotActionLink(
                        label="Review in Data Quality",
                        action_type="navigate_section",
                        target="data-quality",
                    )
                ],
                "total_matching": iq_res.total,
            }

        if tool == "get_warranty_summary":
            EmptyArgs.model_validate(raw_arguments)
            w = get_warranty_overview(db)
            exp_res = get_paginated_devices(
                db,
                warranty_state="expiring_soon",
                sort_by="warranty_end",
                sort_order="asc",
                page=1,
                page_size=5,
            )
            return {
                "answer": (
                    f"Warranty overview: {w['expired']} expired, {w['expiring_soon']} expiring within 90 days, "
                    f"{w['healthy']} healthy, {w['invalid_relationship']} with warranty end before purchase date, "
                    f"and {w['missing_or_invalid_date']} with missing or non-ISO dates."
                ),
                "applied_filters": {},
                "data_source": "devices + data_quality_issues tables",
                "metrics": [
                    CopilotMetric(label="Expired", value=w["expired"]),
                    CopilotMetric(label="Expiring (90d)", value=w["expiring_soon"]),
                    CopilotMetric(label="Healthy", value=w["healthy"]),
                    CopilotMetric(label="Invalid Dates", value=w["invalid_relationship"]),
                ],
                "devices": exp_res.items,
                "issues": [],
                "suggestions": [],
                "actions": [
                    CopilotActionLink(
                        label="Open Warranty Intelligence",
                        action_type="navigate_section",
                        target="warranty",
                    )
                ],
                "total_matching": w["expired"] + w["expiring_soon"],
            }

        if tool == "get_expiring_warranties":
            w_args = WarrantyArgs.model_validate(raw_arguments)
            country = _normalize_country_filter(w_args.country)
            w_res = get_paginated_devices(
                db,
                warranty_state=w_args.warranty_state,
                device_type=w_args.device_type,
                country=country,
                sort_by="warranty_end",
                sort_order="asc",
                page=1,
                page_size=w_args.limit,
            )
            total = w_res.pagination.total_items
            label = w_args.warranty_state.replace("_", " ")
            answer = (
                f"Found {total} device(s) in '{label}' warranty category"
                f"{f' in {country}' if country else ''}"
                f"{f' ({w_args.device_type})' if w_args.device_type else ''}."
            )
            return {
                "answer": answer,
                "applied_filters": {
                    k: v
                    for k, v in {
                        "warranty_state": w_args.warranty_state,
                        "device_type": w_args.device_type,
                        "country": country,
                    }.items()
                    if v is not None
                },
                "data_source": "devices table",
                "metrics": [CopilotMetric(label="Matching Warranties", value=total)],
                "devices": w_res.items,
                "issues": [],
                "suggestions": [],
                "actions": [
                    CopilotActionLink(
                        label="Open Warranty Page",
                        action_type="navigate_section",
                        target="warranty",
                    )
                ],
                "total_matching": total,
            }

        if tool == "create_correction_suggestion":
            sug_args = CreateSuggestionArgs.model_validate(raw_arguments)
            issue_ids: list[str] = []
            if sug_args.issue_type:
                q_res = list_quality_issues(
                    db,
                    resolution_status="open",
                    issue_type=sug_args.issue_type,
                )
                issue_ids = [i.id for i in q_res.items[: sug_args.limit]]
                if not issue_ids:
                    return {
                        "answer": f"No open '{sug_args.issue_type}' issues were found to generate proposals for.",
                        "applied_filters": {"issue_type": sug_args.issue_type},
                        "data_source": "data_quality_issues",
                        "metrics": [],
                        "devices": [],
                        "issues": [],
                        "suggestions": [],
                        "actions": [],
                        "total_matching": 0,
                    }
            gen_res = await generate_ai_suggestions(
                db,
                GenerateSuggestionsRequest(
                    issue_ids=issue_ids,
                    asset_tags=[t.strip().upper() for t in sug_args.asset_tags if t.strip()],
                    limit=sug_args.limit,
                ),
                settings=settings,
            )
            manual_count = sum(1 for s in gen_res.generated if s.validation_status != "valid")
            auto_count = len(gen_res.generated) - manual_count
            answer = (
                f"Prepared {len(gen_res.generated)} proposal(s) in the AI Review Queue "
                f"({auto_count} ready for human approval, {manual_count} flagged for manual verification). "
                "No device records were modified; explicit human approval is required."
            )
            return {
                "answer": answer,
                "applied_filters": {
                    k: v
                    for k, v in {
                        "asset_tags": sug_args.asset_tags or None,
                        "issue_type": sug_args.issue_type,
                    }.items()
                    if v is not None
                },
                "data_source": "ai_suggestions queue (human approval required)",
                "metrics": [
                    CopilotMetric(label="Proposals Queued", value=len(gen_res.generated)),
                    CopilotMetric(label="Manual Verification", value=manual_count),
                ],
                "devices": [],
                "issues": [],
                "suggestions": gen_res.generated,
                "actions": [
                    CopilotActionLink(
                        label="Open AI Review Queue",
                        action_type="navigate_section",
                        target="data-quality",
                    )
                ],
                "total_matching": len(gen_res.generated),
            }

    except ValidationError as exc:
        raise AppError(
            "COPILOT_INVALID_TOOL_ARGS",
            "Copilot tool arguments failed schema validation.",
            status_code=422,
            details={"errors": str(exc)[:200]},
        ) from exc

    raise AppError("COPILOT_UNKNOWN_TOOL", f"Tool '{tool}' is not permitted.", status_code=400)


# Re-export canonical constants check to keep imports clean
_ = (CANONICAL_DEVICE_TYPES,)
