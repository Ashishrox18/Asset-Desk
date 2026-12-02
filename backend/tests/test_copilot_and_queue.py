"""Tests for Asset Operations Copilot tools, grounding, fallback resilience, and paginated queue."""

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import AppError
from app.schemas.copilot import CopilotChatRequest
from app.services.copilot_service import handle_copilot_chat
from app.services.copilot_tools import execute_copilot_tool


def test_copilot_asset_summary_and_device_search(client: TestClient) -> None:
    res_sum = client.post("/api/copilot/chat", json={"message": "Summarize my asset inventory"})
    assert res_sum.status_code == 200
    body = res_sum.json()
    assert body["tool_used"] == "get_asset_summary"
    assert body["is_mock"] is True
    assert body["total_matching"] == 300
    assert "300" in body["answer"]

    res_repair = client.post("/api/copilot/chat", json={"message": "Show laptops under repair"})
    assert res_repair.status_code == 200
    rep_body = res_repair.json()
    assert rep_body["tool_used"] == "search_devices"
    assert rep_body["applied_filters"]["device_type"] == "laptop"
    assert rep_body["applied_filters"]["status"] == "In Repair"
    assert all(
        d["device_type"] == "laptop" and d["status"] == "In Repair" for d in rep_body["devices"]
    )


def test_copilot_quality_warranty_and_unknown_device(client: TestClient) -> None:
    res_dup = client.post(
        "/api/copilot/chat", json={"message": "Which devices have duplicate serial numbers?"}
    )
    assert res_dup.status_code == 200
    dup_body = res_dup.json()
    assert dup_body["tool_used"] == "get_data_quality_issues"
    assert dup_body["total_matching"] == 16

    res_war = client.post("/api/copilot/chat", json={"message": "Which warranties need attention?"})
    assert res_war.status_code == 200
    assert res_war.json()["tool_used"] == "get_expiring_warranties"

    res_unknown = client.post("/api/copilot/chat", json={"message": "Tell me about AD-9999"})
    assert res_unknown.status_code == 200
    unk_body = res_unknown.json()
    assert unk_body["total_matching"] == 0
    assert "not found" in unk_body["answer"].lower()


def test_copilot_contextual_device_explanation_and_suggestion_creation(client: TestClient) -> None:
    # Contextual question from AD-1003 detail drawer
    ctx_res = client.post(
        "/api/copilot/chat",
        json={
            "message": "Why is this device flagged?",
            "context": {"active_section": "devices", "selected_asset_tag": "AD-1003"},
        },
    )
    assert ctx_res.status_code == 200
    ctx_body = ctx_res.json()
    assert ctx_body["tool_used"] == "explain_device_issue"
    assert "AD-1003" in ctx_body["answer"]
    assert len(ctx_body["issues"]) >= 1

    # Ask Copilot to prepare fix for inconsistent country on AD-1003 -> must NOT auto-apply
    fix_res = client.post(
        "/api/copilot/chat",
        json={
            "message": "Suggest a fix for this device",
            "context": {"selected_asset_tag": "AD-1003"},
        },
    )
    assert fix_res.status_code == 200
    fix_body = fix_res.json()
    assert fix_body["tool_used"] == "create_correction_suggestion"
    assert len(fix_body["suggestions"]) == 1
    sug = fix_body["suggestions"][0]
    assert sug["review_status"] == "pending"

    # Device must remain unchanged until explicit human approval
    assert client.get("/api/devices/AD-1003").json()["country"] == "DE"

    # Explicit human approval updates device
    app_res = client.post(f"/api/ai/suggestions/{sug['id']}/approve")
    assert app_res.status_code == 200
    assert client.get("/api/devices/AD-1003").json()["country"] == "Germany"


@pytest.mark.asyncio
async def test_copilot_rejects_invalid_tool_args_and_handles_llm_timeout(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    cfg = Settings(
        _env_file=None,  # type: ignore[call-arg]
        ai_provider="gemini",
        gemini_api_key="fake-test-key",
        ai_max_retries=0,
    )

    with pytest.raises(AppError) as bad_args:
        await execute_copilot_tool(
            db_session,
            tool="search_devices",
            raw_arguments={"limit": 9999},
            settings=cfg,
        )
    assert bad_args.value.code == "COPILOT_INVALID_TOOL_ARGS"

    async def mock_timeout(*_args, **_kwargs):
        raise httpx.TimeoutException("Timed out")

    monkeypatch.setattr(httpx.AsyncClient, "post", mock_timeout)
    res = await handle_copilot_chat(
        db_session,
        CopilotChatRequest(message="Summarize my asset inventory"),
        settings=cfg,
    )
    assert res.tool_used == "get_asset_summary"
    assert res.provider == "gemini_fallback"
    assert res.total_matching == 300


def test_paginated_suggestion_queue_and_command_center_summaries(client: TestClient) -> None:
    # Generate 15 suggestions (> 10)
    gen_res = client.post("/api/ai/suggestions", json={"limit": 15})
    assert gen_res.status_code == 200
    assert len(gen_res.json()["generated"]) == 15

    page1 = client.get("/api/ai/suggestions/queue?review_status=pending&page=1&page_size=10").json()
    page2 = client.get("/api/ai/suggestions/queue?review_status=pending&page=2&page_size=10").json()
    assert page1["pagination"]["total_items"] == 15
    assert page1["pagination"]["total_pages"] == 2
    assert len(page1["items"]) == 10
    assert len(page2["items"]) == 5

    ids1 = {s["id"] for s in page1["items"]}
    ids2 = {s["id"] for s in page2["items"]}
    assert ids1.isdisjoint(ids2)

    dq_summary = client.get("/api/data-quality/summary").json()
    assert dq_summary["total_open"] == 150
    assert dq_summary["awaiting_review"] == 15

    w_summary = client.get("/api/data-quality/warranty-summary").json()
    assert (
        w_summary["expired"]
        + w_summary["expiring_soon"]
        + w_summary["healthy"]
        + w_summary["missing_or_invalid_date"]
        == 300
    )
