"""AI Data-Quality Assistant providers (Groq, Google Gemini, and deterministic mock mode)."""

import asyncio
import json
import logging
import re
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

import httpx
from pydantic import ValidationError

from app.core.config import Settings, get_settings
from app.core.constants import (
    ALLOWED_AI_FIELDS,
    CANONICAL_COUNTRIES,
    CANONICAL_MANUFACTURERS,
    CANONICAL_STATUSES,
    COUNTRY_ALIASES,
    MANUFACTURER_ALIASES,
    STATUS_ALIASES,
)
from app.core.errors import AppError
from app.models.device import Device
from app.models.quality import DataQualityIssue
from app.schemas.quality import AIProposalPayload
from app.services.csv_import import parse_flexible_date, parse_strict_iso_date

logger = logging.getLogger("asset_desk.ai")


@dataclass(slots=True)
class ProviderResult:
    proposal: AIProposalPayload
    provider: str
    model_name: str
    is_mock: bool
    validation_status: str


def _strip_json_fences(raw_text: str) -> str:
    cleaned = raw_text.strip()
    # Strip Qwen/thinking-model <think>...</think> blocks emitted before the JSON.
    cleaned = re.sub(r"<think>.*?</think>", "", cleaned, flags=re.DOTALL).strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    if cleaned.endswith("```"):
        cleaned = re.sub(r"\s*```$", "", cleaned)
    # If the model still wrapped its answer in prose, extract the first {...} block.
    if not cleaned.startswith("{"):
        m = re.search(r"\{.*\}", cleaned, re.DOTALL)
        if m:
            cleaned = m.group(0)
    return cleaned.strip()


def validate_proposal_against_issue(
    proposal: AIProposalPayload,
    device: Device,
    issue: DataQualityIssue,
) -> tuple[bool, str]:
    """Validate an AI proposal strictly against backend rules before saving or applying."""
    if proposal.asset_tag != device.asset_tag:
        return False, "Mismatched asset_tag in AI response."
    if proposal.field not in ALLOWED_AI_FIELDS:
        return False, f"Field '{proposal.field}' cannot be modified by AI."
    if proposal.field != issue.field_name:
        return False, f"Proposed field '{proposal.field}' does not match issue field '{issue.field_name}'."

    val = proposal.suggested_value

    if issue.issue_type in {"missing_serial_number", "duplicate_serial_number", "missing_assigned_user"}:
        if val is not None and str(val).strip() != "":
            return False, "AI is not permitted to invent serial numbers or employee assignments."
        return False, "manual_review_required"

    if issue.issue_type == "invalid_cost" and (device.cost is None or device.cost == 0):
        if val is not None:
            return False, "Missing or zero device cost requires invoice verification; AI cannot fabricate cost."
        return False, "manual_review_required"

    if proposal.field == "status":
        if val is None:
            return False, "manual_review_required"
        if val not in CANONICAL_STATUSES:
            return False, f"Suggested status '{val}' is not a valid canonical status."

    elif proposal.field == "country":
        if val is None:
            return False, "manual_review_required"
        if val not in CANONICAL_COUNTRIES:
            return False, f"Suggested country '{val}' is not in canonical country catalog."

    elif proposal.field == "manufacturer":
        if val is None:
            return False, "manual_review_required"
        if val not in CANONICAL_MANUFACTURERS:
            return False, f"Suggested manufacturer '{val}' is not in canonical vendor catalog."

    elif proposal.field in {"purchase_date", "warranty_end"}:
        if not val or parse_strict_iso_date(val) is None:
            return False, f"Suggested date '{val}' is not valid ISO YYYY-MM-DD."
        parsed_new = parse_strict_iso_date(val)
        assert parsed_new is not None
        if proposal.field == "warranty_end":
            p_date = parse_flexible_date(device.purchase_date)
            if p_date and parsed_new < p_date:
                return False, "Suggested warranty_end cannot precede purchase_date."
        elif proposal.field == "purchase_date":
            w_date = parse_flexible_date(device.warranty_end)
            if w_date and w_date < parsed_new:
                return False, "Suggested purchase_date cannot be after warranty_end."

    elif proposal.field == "cost":
        if val is None:
            return False, "manual_review_required"
        try:
            num = float(val)
        except ValueError:
            return False, "Suggested cost must be numeric."
        if num <= 0:
            return False, "Suggested cost must be greater than zero."

    elif proposal.field == "assigned_to":
        if issue.issue_type == "unexpected_assigned_user":
            if val not in (None, ""):
                return False, "Clearing unexpected assignee requires empty value."

    return True, "valid"


def generate_mock_proposal(device: Device, issue: DataQualityIssue) -> ProviderResult:
    """Deterministic, schema-valid mock provider requiring no external API key."""
    field = issue.field_name
    orig = issue.original_value

    suggested: str | None = None
    reason = ""
    confidence = 0.0

    if issue.issue_type == "inconsistent_country":
        canonical = COUNTRY_ALIASES.get((orig or "").strip().lower())
        suggested = canonical
        reason = f"Normalized country alias/casing '{orig}' to canonical ISO country '{canonical}'."
        confidence = 0.97

    elif issue.issue_type == "inconsistent_status":
        canonical = STATUS_ALIASES.get((orig or "").strip().lower())
        suggested = canonical
        reason = f"Standardized lifecycle variant '{orig}' to canonical status '{canonical}'."
        confidence = 0.95

    elif issue.issue_type == "inconsistent_manufacturer":
        canonical = MANUFACTURER_ALIASES.get((orig or "").strip().lower())
        suggested = canonical
        reason = f"Consolidated vendor alias '{orig}' to standard manufacturer name '{canonical}'."
        confidence = 0.96

    elif issue.issue_type == "invalid_date_format":
        parsed = parse_flexible_date(orig)
        suggested = parsed.isoformat() if parsed else None
        reason = f"Reformatted regional date '{orig}' to standard ISO-8601 format (YYYY-MM-DD)."
        confidence = 0.94 if suggested else 0.2

    elif issue.issue_type == "unexpected_assigned_user":
        suggested = ""
        reason = (
            f"Device lifecycle state is '{device.status}'; clearing stale assignee '{orig}' "
            "prevents inaccurate custody records."
        )
        confidence = 0.88

    elif issue.issue_type == "warranty_before_purchase":
        p_date = parse_flexible_date(device.purchase_date)
        years = 3 if device.device_type.lower() in {"laptop", "monitor"} else 2
        if p_date:
            try:
                est = p_date.replace(year=p_date.year + years)
            except ValueError:
                est = p_date + timedelta(days=365 * years)
            suggested = est.isoformat()
            reason = (
                f"Warranty end ({orig}) precedes purchase date ({device.purchase_date}); "
                f"proposing standard {years}-year corporate warranty term ({suggested}). Verify against vendor invoice."
            )
            confidence = 0.72
        else:
            suggested = None
            reason = "Cannot estimate warranty term without a valid purchase date; manual review required."
            confidence = 0.25

    elif issue.issue_type == "invalid_cost":
        if device.cost is not None and device.cost < 0:
            suggested = str(int(abs(device.cost)))
            reason = (
                f"Negative cost ({orig}) appears to be a sign-entry typo; "
                f"proposing positive amount {suggested}. Verify procurement receipt."
            )
            confidence = 0.76
        else:
            suggested = None
            reason = "Missing or zero unit cost cannot be safely inferred; manual procurement lookup required."
            confidence = 0.20

    elif issue.issue_type == "missing_serial_number":
        suggested = None
        reason = "Serial numbers are hardware-unique and cannot be invented by AI; physical label check required."
        confidence = 0.15

    elif issue.issue_type == "duplicate_serial_number":
        suggested = None
        reason = "Duplicate serial number conflict requires verifying physical hardware tags on the affected assets."
        confidence = 0.18

    elif issue.issue_type == "missing_assigned_user":
        suggested = None
        reason = (
            "Active 'In Use' asset is missing a custodian; AI refuses to guess employee names—verify MDM/HR roster."
        )
        confidence = 0.15

    else:
        suggested = issue.suggested_correction
        reason = "Proposed correction derived from enterprise standardization catalog."
        confidence = 0.70

    payload = AIProposalPayload(
        asset_tag=device.asset_tag,
        field=field,  # type: ignore[arg-type]
        original_value=orig,
        suggested_value=suggested,
        reason=reason,
        confidence=confidence,
    )
    is_valid, status_label = validate_proposal_against_issue(payload, device, issue)
    return ProviderResult(
        proposal=payload,
        provider="mock",
        model_name="deterministic-rule-mock-v1",
        is_mock=True,
        validation_status="valid" if is_valid else status_label,
    )


def _build_minimal_gemini_prompt(device: Device, issue: DataQualityIssue) -> str:
    """Construct minimal non-PII JSON-mode prompt without sending sensitive employee names."""
    assigned_indicator = "[REDACTED_PRESENT]" if device.assigned_to else "[EMPTY]"
    context = {
        "asset_tag": device.asset_tag,
        "field": issue.field_name,
        "issue_type": issue.issue_type,
        "original_value": issue.original_value,
        "explanation": issue.explanation,
        "minimal_device_context": {
            "device_type": device.device_type,
            "manufacturer": device.manufacturer,
            "model": device.model,
            "status": device.status,
            "country": device.country,
            "purchase_date": device.purchase_date,
            "warranty_end": device.warranty_end,
            "assigned_to": assigned_indicator,
            "cost": device.cost,
        },
        "canonical_allowed_values": {
            "status": list(CANONICAL_STATUSES),
            "country": list(CANONICAL_COUNTRIES),
            "manufacturer": list(CANONICAL_MANUFACTURERS),
        },
    }
    return (
        "You are an enterprise IT asset data-quality assistant. Propose ONE strict JSON correction "
        "for the given device field issue. Never invent serial numbers, employee names, or missing zero costs "
        "(return suggested_value: null with low confidence if manual verification is required). "
        'When clearing unexpected_assigned_user, return suggested_value as empty string "". '
        "Required JSON keys: asset_tag, field, original_value, suggested_value, reason, confidence (0..1).\n\n"
        f"INPUT:\n{json.dumps(context)}"
    )


def _parse_and_validate_text_output(
    text_out: str,
    *,
    device: Device,
    issue: DataQualityIssue,
    provider: str,
    model: str,
) -> ProviderResult:
    try:
        parsed_dict = json.loads(_strip_json_fences(text_out))
        if parsed_dict.get("suggested_value") is not None and not isinstance(parsed_dict.get("suggested_value"), str):
            parsed_dict["suggested_value"] = str(parsed_dict["suggested_value"])
        if parsed_dict.get("original_value") is not None and not isinstance(parsed_dict.get("original_value"), str):
            parsed_dict["original_value"] = str(parsed_dict["original_value"])
        proposal = AIProposalPayload.model_validate(parsed_dict)
    except (TypeError, json.JSONDecodeError, ValidationError) as exc:
        raise AppError(
            "AI_INVALID_OUTPUT",
            "AI provider returned malformed or schema-invalid JSON output.",
            status_code=502,
            details={"reason": str(exc)[:180]},
        ) from exc

    is_valid, validation_label = validate_proposal_against_issue(proposal, device, issue)
    if not is_valid and validation_label != "manual_review_required":
        raise AppError(
            "AI_INVALID_OUTPUT",
            f"AI proposal failed backend safety validation: {validation_label}",
            status_code=422,
        )

    return ProviderResult(
        proposal=proposal,
        provider=provider,
        model_name=model,
        is_mock=False,
        validation_status="valid" if is_valid else "manual_review_required",
    )


async def _post_with_retries(
    *,
    url: str,
    headers: dict[str, str],
    body: dict[str, Any],
    provider_label: str,
    settings: Settings,
) -> dict[str, Any]:
    attempts = 1 + max(0, min(settings.ai_max_retries, 2))
    last_error: Exception | None = None

    async with httpx.AsyncClient(timeout=settings.ai_timeout_seconds) as client:
        for attempt in range(attempts):
            try:
                response = await client.post(url, headers=headers, json=body)
            except httpx.TimeoutException as exc:
                last_error = exc
                logger.warning("%s request timed out on attempt %s", provider_label, attempt + 1)
                if attempt + 1 < attempts:
                    await asyncio.sleep(0.5)
                    continue
                raise AppError(
                    "AI_TIMEOUT",
                    "AI provider timed out while generating correction suggestion.",
                    status_code=504,
                ) from exc
            except httpx.HTTPError as exc:
                last_error = exc
                logger.warning("%s network failure: %s", provider_label, exc.__class__.__name__)
                if attempt + 1 < attempts:
                    await asyncio.sleep(0.5)
                    continue
                raise AppError(
                    "AI_UNAVAILABLE",
                    "AI provider service is currently unreachable.",
                    status_code=503,
                ) from exc

            if response.status_code == 429:
                raise AppError(
                    "AI_RATE_LIMITED",
                    "AI provider rate limit exceeded. Please try again shortly or switch to mock mode.",
                    status_code=429,
                )
            if response.status_code >= 500 and attempt + 1 < attempts:
                await asyncio.sleep(0.5)
                continue
            if response.status_code >= 400:
                logger.error("%s API error status=%s", provider_label, response.status_code)
                raise AppError(
                    "AI_UNAVAILABLE",
                    "AI provider rejected the request or is unavailable.",
                    status_code=502,
                )

            try:
                return response.json()  # type: ignore[no-any-return]
            except (ValueError, json.JSONDecodeError) as exc:
                raise AppError(
                    "AI_INVALID_OUTPUT",
                    "AI provider returned unreadable response payload.",
                    status_code=502,
                ) from exc

    raise AppError(
        "AI_UNAVAILABLE",
        "AI provider failed to respond after retry.",
        status_code=503,
        details={"error": last_error.__class__.__name__ if last_error else "unknown"},
    )


async def call_gemini_provider(
    device: Device,
    issue: DataQualityIssue,
    settings: Settings,
) -> ProviderResult:
    """Call Google Gemini API with strict schema parsing, timeout, and capped retry."""
    api_key = settings.gemini_api_key.strip()
    if not api_key:
        raise AppError("AI_CONFIG_ERROR", "Gemini API key is not configured.")

    model = settings.ai_model or "gemini-2.0-flash"
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    prompt = _build_minimal_gemini_prompt(device, issue)
    body = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.1,
            "responseMimeType": "application/json",
            "maxOutputTokens": 512,
        },
    }
    headers = {"Content-Type": "application/json", "x-goog-api-key": api_key}

    raw_json = await _post_with_retries(
        url=url,
        headers=headers,
        body=body,
        provider_label="Gemini",
        settings=settings,
    )
    try:
        text_out = raw_json["candidates"][0]["content"]["parts"][0]["text"]
    except (KeyError, IndexError, TypeError) as exc:
        raise AppError(
            "AI_INVALID_OUTPUT",
            "AI provider returned malformed or schema-invalid JSON output.",
            status_code=502,
        ) from exc

    return _parse_and_validate_text_output(
        text_out,
        device=device,
        issue=issue,
        provider="gemini",
        model=model,
    )


async def call_groq_provider(
    device: Device,
    issue: DataQualityIssue,
    settings: Settings,
) -> ProviderResult:
    """Call Groq OpenAI-compatible chat completions API in strict JSON object mode."""
    api_key = settings.groq_api_key.strip()
    if not api_key:
        raise AppError("AI_CONFIG_ERROR", "Groq API key is not configured.")

    model = settings.groq_model or "qwen/qwen3.8-27b"
    url = "https://api.groq.com/openai/v1/chat/completions"
    prompt = _build_minimal_gemini_prompt(device, issue)
    body = {
        "model": model,
        "messages": [
            {
                "role": "system",
                "content": "You output ONLY strict JSON matching the requested schema. No extra prose.",
            },
            {"role": "user", "content": prompt},
        ],
        "response_format": {"type": "json_object"},
        "temperature": 0.1,
        "max_tokens": 512,
        # Disable thinking tokens on reasoning-capable models (Qwen3, etc.)
        # to avoid <think>...</think> prefixes in JSON output and reduce latency.
        "reasoning_effort": "none",
    }
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {api_key}",
    }

    raw_json = await _post_with_retries(
        url=url,
        headers=headers,
        body=body,
        provider_label="Groq",
        settings=settings,
    )
    try:
        text_out = raw_json["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError) as exc:
        raise AppError(
            "AI_INVALID_OUTPUT",
            "AI provider returned malformed or schema-invalid JSON output.",
            status_code=502,
        ) from exc

    return _parse_and_validate_text_output(
        text_out,
        device=device,
        issue=issue,
        provider="groq",
        model=model,
    )


async def generate_suggestion_for_issue(
    device: Device,
    issue: DataQualityIssue,
    settings: Settings | None = None,
) -> ProviderResult:
    """Dispatch issue correction generation to configured AI provider or deterministic mock."""
    cfg = settings or get_settings()
    provider = cfg.effective_ai_provider
    if provider == "gemini":
        return await call_gemini_provider(device, issue, cfg)
    if provider == "groq":
        return await call_groq_provider(device, issue, cfg)
    return generate_mock_proposal(device, issue)
