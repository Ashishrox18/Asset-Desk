"""Backend tests for CSV import idempotency, device CRUD, search, filtering, and validation."""

from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.constants import COUNTRY_BUCKETS
from app.models.device import Device
from app.services.csv_import import import_devices_from_csv

CSV_PATH = Path(__file__).resolve().parents[2] / "data" / "devices_setA.csv"


def test_csv_import_is_idempotent_and_preserves_dirty_values(db_session: Session) -> None:
    initial_count = db_session.scalar(select(func.count(Device.asset_tag)))
    assert initial_count == 300

    # Preserves dirty values without silent alteration
    de_device = db_session.scalar(select(Device).where(Device.asset_tag == "AD-1003"))
    assert de_device is not None
    assert de_device.country == "DE"

    slash_date_device = db_session.scalar(select(Device).where(Device.asset_tag == "AD-1005"))
    assert slash_date_device is not None
    assert slash_date_device.purchase_date == "22/07/2026"

    # Second import run must skip all 300 existing records and create zero duplicates
    rerun = import_devices_from_csv(db_session, CSV_PATH)
    assert rerun.total_rows == 300
    assert rerun.imported_count == 0
    assert rerun.skipped_existing_count == 300
    assert db_session.scalar(select(func.count(Device.asset_tag))) == 300


def test_device_listing_pagination_and_sorting(client: TestClient) -> None:
    res = client.get("/api/devices?page=1&page_size=15&sort_by=asset_tag&sort_order=asc")
    assert res.status_code == 200
    body = res.json()
    assert len(body["items"]) == 15
    assert body["pagination"]["total_items"] == 300
    assert body["pagination"]["total_pages"] == 20
    assert body["items"][0]["asset_tag"] == "AD-1001"


def test_device_search_and_filters(client: TestClient) -> None:
    res_search = client.get("/api/devices?search=Elena%20Smith")
    assert res_search.status_code == 200
    items = res_search.json()["items"]
    assert any(d["asset_tag"] == "AD-1005" for d in items)

    res_filter = client.get("/api/devices?country=Germany&device_type=laptop&status=In%20Use")
    assert res_filter.status_code == 200
    filtered = res_filter.json()["items"]
    assert len(filtered) > 0
    # Filters group raw spellings into canonical buckets ("DE" belongs to the Germany bucket),
    # while responses keep raw values so operators can see flagged anomalies.
    germany_bucket = set(COUNTRY_BUCKETS["Germany"])
    assert all(
        d["country"].strip().lower() in germany_bucket
        and d["device_type"] == "laptop"
        and d["status"] == "In Use"
        for d in filtered
    )
    # Raw-spelling rows (e.g. country "DE") must be found by the canonical filter.
    assert any(d["country"] != "Germany" for d in filtered)


def test_device_detail_and_not_found(client: TestClient) -> None:
    ok_res = client.get("/api/devices/AD-1001")
    assert ok_res.status_code == 200
    assert ok_res.json()["manufacturer"] == "HP"

    missing_res = client.get("/api/devices/AD-9999")
    assert missing_res.status_code == 404
    assert missing_res.json()["error"]["code"] == "NOT_FOUND"


def test_valid_device_update_resolves_issue_and_updates_dashboard(client: TestClient) -> None:
    before_summary = client.get("/api/dashboard/summary").json()

    patch_res = client.patch(
        "/api/devices/AD-1003",
        json={"country": "Germany"},
    )
    assert patch_res.status_code == 200
    updated = patch_res.json()
    assert updated["country"] == "Germany"
    assert updated["open_issue_count"] == 0

    after_summary = client.get("/api/dashboard/summary").json()
    assert after_summary["open_issues_count"] == before_summary["open_issues_count"] - 1


def test_invalid_device_update_is_rejected_with_clear_validation_error(client: TestClient) -> None:
    # Warranty date earlier than purchase date
    bad_warranty = client.patch(
        "/api/devices/AD-1001",
        json={"purchase_date": "2024-05-01", "warranty_end": "2023-05-01"},
    )
    assert bad_warranty.status_code == 422
    assert "earlier than purchase date" in bad_warranty.json()["error"]["message"].lower()

    # Non-ISO slash date format
    bad_date_fmt = client.patch(
        "/api/devices/AD-1001",
        json={"purchase_date": "01/05/2024"},
    )
    assert bad_date_fmt.status_code == 422

    # Negative cost
    bad_cost = client.patch(
        "/api/devices/AD-1001",
        json={"cost": -100},
    )
    assert bad_cost.status_code == 422

    # Non-canonical status
    bad_status = client.patch(
        "/api/devices/AD-1001",
        json={"status": "Assigned"},
    )
    assert bad_status.status_code == 422
