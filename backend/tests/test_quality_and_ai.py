"""Backend tests for Data Quality rules, AI provider safety, mock mode, and human approval workflow."""

import json

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import AppError
from app.models.device import Device
from app.models.quality import AISuggestion, AuditLog, DataQualityIssue
from app.schemas.quality import AIProposalPayload
from app.services.ai_provider import (
    _build_minimal_gemini_prompt,
    call_gemini_provider,
    call_groq_provider,
    validate_proposal_against_issue,
)
from app.services.data_quality import reconcile_data_quality_issues


def test_data_quality_engine_detects_expected_anomalies_without_duplicates(
    db_session: Session,
) -> None:
    issues = list(db_session.scalars(select(DataQualityIssue)).all())
    assert len(issues) == 150

    issue_types = {i.issue_type for i in issues}
    assert {
        "missing_serial_number",
        "duplicate_serial_number",
        "inconsistent_country",
        "inconsistent_status",
        "inconsistent_manufacturer",
        "invalid_date_format",
        "warranty_before_purchase",
        "invalid_cost",
        "missing_assigned_user",
        "unexpected_assigned_user",
    }.issubset(issue_types)

    dup_issues = [i for i in issues if i.issue_type == "duplicate_serial_number"]
    assert len(dup_issues) == 16  # 8 duplicate serial pairs across 16 devices

    # Re-running reconciliation must NOT create duplicate issues
    rescan = reconcile_data_quality_issues(db_session)
    assert rescan["created"] == 0
    assert len(list(db_session.scalars(select(DataQualityIssue)).all())) == 150


def test_ai_proposal_validation_blocks_unsafe_or_irrelevant_suggestions(db_session: Session) -> None:
    device = db_session.scalar(select(Device).where(Device.asset_tag == "AD-1003"))
    issue = db_session.scalar(
        select(DataQualityIssue).where(
            DataQualityIssue.asset_tag == "AD-1003",
            DataQualityIssue.issue_type == "inconsistent_country",
        )
    )
    assert device is not None and issue is not None

    # Wrong field
    bad_field = AIProposalPayload(
        asset_tag="AD-1003",
        field="status",
        original_value="DE",
        suggested_value="In Use",
        reason="Mismatch test",
        confidence=0.9,
    )
    ok, msg = validate_proposal_against_issue(bad_field, device, issue)
    assert not ok
    assert "does not match issue field" in msg

    # Missing serial must not accept fabricated serial
    serial_dev = db_session.scalar(select(Device).where(Device.serial_number.is_(None)))
    assert serial_dev is not None
    serial_issue = db_session.scalar(
        select(DataQualityIssue).where(
            DataQualityIssue.asset_tag == serial_dev.asset_tag,
            DataQualityIssue.issue_type == "missing_serial_number",
        )
    )
    assert serial_issue is not None
    fabricated_serial = AIProposalPayload(
        asset_tag=serial_dev.asset_tag,
        field="serial_number",
        original_value=None,
        suggested_value="FAKE-SERIAL-999",
        reason="Guess",
        confidence=0.8,
    )
    ok_serial, msg_serial = validate_proposal_against_issue(fabricated_serial, serial_dev, serial_issue)
    assert not ok_serial
    assert "not permitted to invent" in msg_serial.lower()


@pytest.mark.asyncio
async def test_gemini_provider_handles_timeout_and_malformed_json(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    device = db_session.scalar(select(Device).where(Device.asset_tag == "AD-1003"))
    issue = db_session.scalar(select(DataQualityIssue).where(DataQualityIssue.asset_tag == "AD-1003"))
    assert device is not None and issue is not None

    # Confirm employee names are redacted from external LLM prompt
    prompt = _build_minimal_gemini_prompt(device, issue)
    assert "Lucas Young" not in prompt
    assert "[REDACTED_PRESENT]" in prompt

    cfg = Settings(
        ai_provider="gemini",
        gemini_api_key="test-fake-key-for-mocking",
        ai_model="gemini-2.0-flash",
        ai_max_retries=0,
    )

    # 1. Timeout simulation
    async def mock_timeout(*_args, **_kwargs):
        raise httpx.TimeoutException("Timed out")

    monkeypatch.setattr(httpx.AsyncClient, "post", mock_timeout)
    with pytest.raises(AppError) as timeout_err:
        await call_gemini_provider(device, issue, cfg)
    assert timeout_err.value.code == "AI_TIMEOUT"

    # 2. Malformed JSON response simulation
    async def mock_bad_json(*_args, **_kwargs):
        return httpx.Response(
            200,
            json={"candidates": [{"content": {"parts": [{"text": "NOT VALID JSON {"}]}}]},
        )

    monkeypatch.setattr(httpx.AsyncClient, "post", mock_bad_json)
    with pytest.raises(AppError) as bad_json_err:
        await call_gemini_provider(device, issue, cfg)
    assert bad_json_err.value.code == "AI_INVALID_OUTPUT"

    # 3. Valid Gemini JSON response simulation
    valid_payload = json.dumps(
        {
            "asset_tag": "AD-1003",
            "field": "country",
            "original_value": "DE",
            "suggested_value": "Germany",
            "reason": "ISO country code DE corresponds to Germany.",
            "confidence": 0.98,
        }
    )

    async def mock_valid_gemini(*_args, **_kwargs):
        return httpx.Response(
            200,
            json={"candidates": [{"content": {"parts": [{"text": valid_payload}]}}]},
        )

    monkeypatch.setattr(httpx.AsyncClient, "post", mock_valid_gemini)
    res = await call_gemini_provider(device, issue, cfg)
    assert res.is_mock is False
    assert res.provider == "gemini"
    assert res.proposal.suggested_value == "Germany"


@pytest.mark.asyncio
async def test_groq_provider_parses_structured_json_and_handles_rate_limit(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    device = db_session.scalar(select(Device).where(Device.asset_tag == "AD-1003"))
    issue = db_session.scalar(select(DataQualityIssue).where(DataQualityIssue.asset_tag == "AD-1003"))
    assert device is not None and issue is not None

    cfg = Settings(
        ai_provider="groq",
        groq_api_key="test-fake-groq-key",
        groq_model="qwen/qwen3.8-27b",
        ai_max_retries=0,
    )

    valid_payload = json.dumps(
        {
            "asset_tag": "AD-1003",
            "field": "country",
            "original_value": "DE",
            "suggested_value": "Germany",
            "reason": "Normalized ISO alias DE to Germany.",
            "confidence": 0.97,
        }
    )

    async def mock_valid_groq(*_args, **_kwargs):
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": valid_payload}}]},
        )

    monkeypatch.setattr(httpx.AsyncClient, "post", mock_valid_groq)
    res = await call_groq_provider(device, issue, cfg)
    assert res.is_mock is False
    assert res.provider == "groq"
    assert res.model_name == "qwen/qwen3.8-27b"
    assert res.proposal.suggested_value == "Germany"

    async def mock_rate_limit(*_args, **_kwargs):
        return httpx.Response(429, json={"error": {"message": "Rate limit"}})

    monkeypatch.setattr(httpx.AsyncClient, "post", mock_rate_limit)
    with pytest.raises(AppError) as rl_err:
        await call_groq_provider(device, issue, cfg)
    assert rl_err.value.code == "AI_RATE_LIMITED"


def test_human_approval_rejection_stale_guard_and_audit_log(client: TestClient) -> None:
    # 1. Generate mock AI suggestion for AD-1003 (country DE -> Germany)
    gen_res = client.post("/api/ai/suggestions", json={"asset_tags": ["AD-1003"], "limit": 5})
    assert gen_res.status_code == 200
    gen_body = gen_res.json()
    assert gen_body["is_mock"] is True
    assert len(gen_body["generated"]) == 1
    sug = gen_body["generated"][0]
    assert sug["suggested_value"] == "Germany"

    # Record must NOT change before explicit approval
    dev_before = client.get("/api/devices/AD-1003").json()
    assert dev_before["country"] == "DE"

    # Duplicate generation on unchanged pending issue must not create duplicate rows
    gen_dup = client.post("/api/ai/suggestions", json={"asset_tags": ["AD-1003"], "limit": 5})
    assert gen_dup.json()["generated"][0]["id"] == sug["id"]

    # 2. Approve suggestion
    app_res = client.post(
        f"/api/ai/suggestions/{sug['id']}/approve",
        json={"reviewed_by": "QA Engineer"},
    )
    assert app_res.status_code == 200
    assert app_res.json()["review_status"] == "approved"

    dev_after = client.get("/api/devices/AD-1003").json()
    assert dev_after["country"] == "Germany"
    assert dev_after["open_issue_count"] == 0

    # Single-use guard: approving again returns 409 Conflict
    double_approve = client.post(f"/api/ai/suggestions/{sug['id']}/approve")
    assert double_approve.status_code == 409

    # 3. Reject workflow on AD-1005 (slash date -> ISO) must NOT alter device
    gen_res_2 = client.post("/api/ai/suggestions", json={"asset_tags": ["AD-1005"], "limit": 5})
    sug_2 = gen_res_2.json()["generated"][0]
    rej_res = client.post(f"/api/ai/suggestions/{sug_2['id']}/reject")
    assert rej_res.status_code == 200
    assert rej_res.json()["review_status"] == "rejected"
    assert client.get("/api/devices/AD-1005").json()["purchase_date"] == "22/07/2026"

    # 4. Stale suggestion guard: generate suggestion on AD-1004, edit device manually, then approve -> 409
    issues_1004 = client.get("/api/data-quality/issues?asset_tag=AD-1004").json()["items"]
    assert len(issues_1004) > 0
    gen_3 = client.post("/api/ai/suggestions", json={"asset_tags": ["AD-1004"], "limit": 5})
    sug_3 = gen_3.json()["generated"][0]

    # Manually fix AD-1004 manufacturer first
    manual_patch = client.patch("/api/devices/AD-1004", json={"manufacturer": "Lenovo"})
    assert manual_patch.status_code == 200

    stale_approve = client.post(f"/api/ai/suggestions/{sug_3['id']}/approve")
    assert stale_approve.status_code == 409

    # 5. Verify Audit Log entries
    audit_res = client.get("/api/audit-log?limit=20").json()
    actions = {a["action"] for a in audit_res}
    assert {"suggestion_generated", "suggestion_approved", "suggestion_rejected", "device_updated"}.issubset(actions)
    assert any(isinstance(a, AuditLog) or "action" in a for a in audit_res)
    assert any(s["id"] == sug_3["id"] for s in client.get("/api/ai/suggestions?review_status=stale").json())
    assert AISuggestion is not None
