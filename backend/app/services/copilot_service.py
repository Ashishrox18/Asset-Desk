"""Asset Operations Copilot orchestrator: intent routing, LLM tool-calling, and grounded execution."""

import json
import logging
import re
from typing import Any

from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.constants import CANONICAL_COUNTRIES, CANONICAL_DEVICE_TYPES, COUNTRY_ALIASES
from app.core.errors import AppError
from app.schemas.copilot import (
    CopilotChatRequest,
    CopilotChatResponse,
    CopilotToolCall,
    ToolName,
)
from app.services.ai_provider import _post_with_retries, _strip_json_fences
from app.services.copilot_tools import execute_copilot_tool

logger = logging.getLogger("asset_desk.copilot")

ASSET_TAG_RE = re.compile(r"\b(AD-\d{3,6})\b", re.IGNORECASE)


def _extract_country(text: str) -> str | None:
    lower = text.lower()
    for country in CANONICAL_COUNTRIES:
        if country.lower() in lower:
            return country
    for alias, canonical in COUNTRY_ALIASES.items():
        if re.search(rf"\b{re.escape(alias)}\b", lower):
            return canonical
    return None


def _extract_device_type(text: str) -> str | None:
    lower = text.lower()
    for dtype in CANONICAL_DEVICE_TYPES:
        if re.search(rf"\b{dtype}s?\b", lower):
            return dtype
    return None


def _extract_status(text: str) -> str | None:
    lower = text.lower()
    if "repair" in lower:
        return "In Repair"
    if "in use" in lower or "assigned" in lower:
        return "In Use"
    if "in stock" in lower or "spare" in lower or "available" in lower:
        return "In Stock"
    if "retired" in lower or "decommissioned" in lower:
        return "Retired"
    return None


def route_intent_deterministically(req: CopilotChatRequest) -> CopilotToolCall:
    """Deterministic intent & entity router requiring no external LLM call."""
    text = req.message.strip()
    lower = text.lower()
    tag_match = ASSET_TAG_RE.search(text)
    explicit_tag = tag_match.group(1).upper() if tag_match else None
    ctx_tag = req.context.selected_asset_tag.strip().upper() if req.context and req.context.selected_asset_tag else None
    active_tag = explicit_tag or ctx_tag

    country = _extract_country(text)
    device_type = _extract_device_type(text)
    status = _extract_status(text)

    # 1. Explicit request to generate/create AI fix suggestions
    if any(k in lower for k in ("fix", "suggest", "proposal", "propose", "generate")):
        if "duplicate" in lower and "serial" in lower:
            return CopilotToolCall(
                tool="create_correction_suggestion",
                arguments={"issue_type": "duplicate_serial_number", "limit": 5},
            )
        if "missing" in lower and "serial" in lower:
            return CopilotToolCall(
                tool="create_correction_suggestion",
                arguments={"issue_type": "missing_serial_number", "limit": 5},
            )
        if "country" in lower or "countries" in lower:
            return CopilotToolCall(
                tool="create_correction_suggestion",
                arguments={"issue_type": "inconsistent_country", "limit": 5},
            )
        if "status" in lower:
            return CopilotToolCall(
                tool="create_correction_suggestion",
                arguments={"issue_type": "inconsistent_status", "limit": 5},
            )
        if "warranty" in lower:
            return CopilotToolCall(
                tool="create_correction_suggestion",
                arguments={"issue_type": "warranty_before_purchase", "limit": 5},
            )
        if active_tag:
            return CopilotToolCall(
                tool="create_correction_suggestion",
                arguments={"asset_tags": [active_tag], "limit": 5},
            )

    # 2. Specific device explanation / inspection
    if active_tag and any(
        k in lower for k in ("why", "flag", "issue", "detail", "explain", "this device", "tell me about", "status of")
    ):
        return CopilotToolCall(tool="explain_device_issue", arguments={"asset_tag": active_tag})

    if explicit_tag and not any(k in lower for k in ("warranty", "search")):
        return CopilotToolCall(tool="get_device_details", arguments={"asset_tag": explicit_tag})

    # 3. Duplicate or missing serial numbers queries
    if "duplicate" in lower and "serial" in lower:
        return CopilotToolCall(
            tool="get_data_quality_issues",
            arguments={"issue_type": "duplicate_serial_number", "limit": 15},
        )
    if "missing" in lower and "serial" in lower:
        return CopilotToolCall(
            tool="get_data_quality_issues",
            arguments={"issue_type": "missing_serial_number", "limit": 15},
        )

    # 4. Data-quality priority / common issues summary
    if any(k in lower for k in ("most common", "prioritize", "priority", "quality summary")):
        return CopilotToolCall(tool="get_data_quality_summary", arguments={})

    # 5. Devices needing data-quality attention
    if any(k in lower for k in ("data-quality", "data quality", "flagged", "issues", "attention")):
        if "warranty" not in lower and "warranties" not in lower:
            if "device" in lower or "show" in lower or "find" in lower:
                return CopilotToolCall(
                    tool="search_devices",
                    arguments={"has_open_issues": True, "limit": 10},
                )
            return CopilotToolCall(tool="get_data_quality_summary", arguments={})

    # 6. Warranty queries
    if "warranty" in lower or "warranties" in lower:
        if "expired" in lower:
            return CopilotToolCall(
                tool="get_expiring_warranties",
                arguments={
                    "warranty_state": "expired",
                    "device_type": device_type,
                    "country": country,
                    "limit": 10,
                },
            )
        if any(k in lower for k in ("soon", "quarter", "ending", "expiring", "attention")):
            return CopilotToolCall(
                tool="get_expiring_warranties",
                arguments={
                    "warranty_state": "expiring_soon",
                    "device_type": device_type,
                    "country": country,
                    "limit": 10,
                },
            )
        return CopilotToolCall(tool="get_warranty_summary", arguments={})

    # 7. Device search with filters (country / device_type / status)
    if country or device_type or status or any(k in lower for k in ("find", "show", "how many", "list")):
        if any(k in lower for k in ("summarize", "overview", "inventory")) and not (country or device_type or status):
            return CopilotToolCall(tool="get_asset_summary", arguments={})
        return CopilotToolCall(
            tool="search_devices",
            arguments={
                "country": country,
                "device_type": device_type,
                "status": status,
                "limit": 10,
            },
        )

    # 8. Default inventory summary
    return CopilotToolCall(tool="get_asset_summary", arguments={})


async def _select_tool_with_llm(
    req: CopilotChatRequest,
    settings: Settings,
) -> CopilotToolCall | None:
    """Use configured Gemini/Groq model strictly to select one validated tool call."""
    tool_catalog = {
        "get_asset_summary": {},
        "search_devices": {
            "search": "str|null",
            "country": "str|null",
            "status": "In Use|In Stock|In Repair|Retired|null",
            "device_type": "laptop|phone|monitor|tablet|null",
            "warranty_state": "expired|expiring_soon|active|null",
            "has_open_issues": "bool|null",
            "limit": "1..25",
        },
        "get_device_details": {"asset_tag": "AD-xxxx"},
        "get_data_quality_summary": {},
        "get_data_quality_issues": {
            "issue_type": "str|null",
            "severity": "critical|high|medium|low|null",
            "asset_tag": "AD-xxxx|null",
            "limit": "1..25",
        },
        "get_warranty_summary": {},
        "get_expiring_warranties": {
            "warranty_state": "expired|expiring_soon|active",
            "device_type": "laptop|phone|monitor|tablet|null",
            "country": "str|null",
            "limit": "1..25",
        },
        "explain_device_issue": {"asset_tag": "AD-xxxx"},
        "create_correction_suggestion": {
            "asset_tags": ["AD-xxxx"],
            "issue_type": "str|null",
            "limit": "1..10",
        },
    }
    ctx_payload = req.context.model_dump(exclude_none=True) if req.context else {}
    prompt = (
        "Select ONE backend tool and JSON arguments to answer the IT asset manager's question. "
        'Output ONLY JSON with keys {"tool": string, "arguments": object}. '
        "Never write SQL.\n"
        f"TOOLS: {json.dumps(tool_catalog)}\n"
        f"CONTEXT: {json.dumps(ctx_payload)}\n"
        f"QUESTION: {req.message}"
    )

    provider = settings.effective_ai_provider
    try:
        if provider == "gemini":
            model = settings.ai_model or "gemini-2.0-flash"
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
            raw = await _post_with_retries(
                url=url,
                headers={"Content-Type": "application/json", "x-goog-api-key": settings.gemini_api_key.strip()},
                body={
                    "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                    "generationConfig": {
                        "temperature": 0.0,
                        "responseMimeType": "application/json",
                        "maxOutputTokens": 256,
                    },
                },
                provider_label="Gemini-Copilot",
                settings=settings,
            )
            text_out = raw["candidates"][0]["content"]["parts"][0]["text"]
        elif provider == "groq":
            model = settings.groq_model or "qwen/qwen3.8-27b"
            raw = await _post_with_retries(
                url="https://api.groq.com/openai/v1/chat/completions",
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {settings.groq_api_key.strip()}",
                },
                body={
                    "model": model,
                    "messages": [
                        {"role": "system", "content": 'Output ONLY valid JSON {"tool": ..., "arguments": {...}}.'},
                        {"role": "user", "content": prompt},
                    ],
                    "response_format": {"type": "json_object"},
                    "temperature": 0.0,
                    "max_tokens": 256,
                },
                provider_label="Groq-Copilot",
                settings=settings,
            )
            text_out = raw["choices"][0]["message"]["content"]
        else:
            return None

        parsed = json.loads(_strip_json_fences(text_out))
        return CopilotToolCall.model_validate(parsed)
    except (AppError, KeyError, IndexError, TypeError, json.JSONDecodeError, ValidationError) as exc:
        logger.warning("Copilot LLM tool-selection fallback triggered: %s", exc)
        return None


async def handle_copilot_chat(
    db: Session,
    req: CopilotChatRequest,
    settings: Settings | None = None,
) -> CopilotChatResponse:
    """Route user question to a validated backend tool and return grounded structured output."""
    cfg = settings or get_settings()
    provider: str = cfg.effective_ai_provider
    is_mock = provider == "mock"

    tool_call: CopilotToolCall | None = None
    if not is_mock:
        tool_call = await _select_tool_with_llm(req, cfg)
        if tool_call is None:
            # Safe fallback to deterministic routing if external LLM times out or returns bad JSON
            provider = f"{provider}_fallback"

    if tool_call is None:
        tool_call = route_intent_deterministically(req)

    result: dict[str, Any] = await execute_copilot_tool(
        db,
        tool=tool_call.tool,
        raw_arguments=tool_call.arguments,
        settings=cfg,
    )

    used_tool: ToolName = tool_call.tool
    return CopilotChatResponse(
        answer=str(result["answer"]),
        tool_used=used_tool,
        applied_filters=result.get("applied_filters", {}),
        data_source=str(result["data_source"]),
        provider=provider,
        is_mock=is_mock,
        metrics=result.get("metrics", []),
        devices=result.get("devices", []),
        issues=result.get("issues", []),
        suggestions=result.get("suggestions", []),
        actions=result.get("actions", []),
        total_matching=result.get("total_matching"),
    )
