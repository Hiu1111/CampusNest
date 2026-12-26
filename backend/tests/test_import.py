import json
import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import app

SAMPLE = (Path(__file__).parent / "data" / "test_listings.csv").read_bytes()
ROW = {
    "title": "TEST ONLY room",
    "address_or_area": "9 Test Street, Apt 9, Brooklyn, NY",
    "campus_id": "nyu-tandon",
    "housing_type": "private_room",
    "rent_usd": 1000,
    "rent_period": "month",
    "source_url": "https://example.com/9",
    "source_checked_at": "2026-12-24",
}


def upload(client, content, type_="text/csv", **params):
    return client.post(
        "/api/import/listings",
        params={"source_name": "Test Source", "permission_confirmed": True, **params},
        content=content,
        headers={"Content-Type": type_},
    )


def upload_rows(client, *rows, **params):
    return upload(client, json.dumps(rows), "application/json", **params)


def search(client, **overrides):
    response = client.post("/api/search", json={"campus_id": "nyu-tandon", **overrides})
    assert response.status_code == 200, response.text
    return response.json()


def by_title(data):
    return {r["listing"]["title"]: r for r in data["matches"] + data["incomplete"]}


def test_csv_import_reaches_search_normalized(imported):
    response = upload(imported, SAMPLE)
    assert response.json() == {
        "source_name": "Test Source",
        "rows_read": 6,
        "stored": 5,
        "duplicates_skipped": 1,
        "outdated_skipped": 0,
    }
    data = search(imported, max_monthly_budget_cents=500_000)
    results = by_title(data)
    assert data["source_mode"] == "imported"
    assert data["excluded"] == {"unavailable": 1}

    weekly = results["TEST ONLY weekly room"]["listing"]
    assert (weekly["rent_cents"], weekly["rent_period"]) == (30_000, "week")
    assert weekly["monthly_rent_cents"] == 130_000  # $300 x 52 / 12
    assert weekly["utilities_cents"] is None
    assert weekly["source_name"] == "Test Source"
    assert weekly["source_url"] == "https://example.com/t-1"
    assert weekly["source_checked_at"].startswith("2026-12-24")

    assert results["TEST ONLY studio"]["budget"]["known_recurring_cost_cents"] == 172_550
    assert results["TEST ONLY two-bedroom"]["listing"]["monthly_rent_cents"] == 300_000
    assert results["TEST ONLY old check"]["warnings"] == ["stale_source"]


def test_imported_listings_are_not_confirmed_fits_without_a_commute(imported):
    upload(imported, SAMPLE)
    data = search(imported)
    assert data["matches"] == []
    assert data["incomplete"]
    for result in data["incomplete"]:
        assert result["commute"]["method"] == "not_calculated"
        assert result["commute"]["estimated_minutes"] is None
        assert result["commute"]["unavailable_reason"] == "routing_off"
        assert result["score"] is None


def test_location_precision_follows_the_address(imported):
    at = {"campus_id": None, "latitude": 40.695, "longitude": -73.986}
    upload_rows(
        imported,
        {**ROW, **at, "title": "building"},
        {**ROW, **at, "title": "area", "address_or_area": "Fort Greene, Brooklyn"},
        {**ROW, "title": "unplaced", "address_or_area": "8 Test Street, Brooklyn, NY"},
    )
    found = {k: v["listing"]["location_precision"] for k, v in by_title(search(imported)).items()}
    assert found == {"building": "exact", "area": "area", "unplaced": None}


def test_demo_and_imported_never_mix(imported, monkeypatch):
    upload(imported, SAMPLE)
    assert {r["listing"]["source_kind"] for r in search(imported)["incomplete"]} == {"imported"}
    assert imported.get("/api/listings/demo-01").status_code == 404
    monkeypatch.setenv("LISTING_MODE", "demo")
    get_settings.cache_clear()
    data = search(imported)
    assert {r["listing"]["source_kind"] for r in data["matches"]} == {"demo"}


def test_no_listings_is_no_coverage_not_demo(imported):
    data = search(imported)
    assert (data["coverage"], data["source_mode"], data["matches"]) == ("none", "imported", [])


def test_listing_far_from_campus_is_not_a_candidate(imported):
    upload(imported, SAMPLE)
    assert search(imported, campus_id="uconn-storrs")["coverage"] == "none"
    # Placed by coordinates, so the other NYU campus nearby sees them too.
    nearby = by_title(search(imported, campus_id="nyu-washington-square"))
    assert set(nearby) == {"TEST ONLY weekly room", "TEST ONLY studio"}


def test_reimport_updates_and_ignores_older_copies(imported):
    row = {**ROW, "external_id": "A"}
    upload_rows(imported, row)
    upload_rows(imported, {**row, "rent_usd": 1100, "source_checked_at": "2026-12-25"})
    old = upload_rows(imported, {**row, "rent_usd": 900, "source_checked_at": "2026-12-01"})
    assert old.json()["outdated_skipped"] == 1
    (result,) = search(imported)["incomplete"]
    assert result["listing"]["rent_cents"] == 110_000


@pytest.mark.parametrize(
    ("change", "field"),
    [
        ({"rent_usd": "lots"}, "rent_usd"),
        ({"rent_usd": 0}, "rent_usd"),
        ({"rent_usd": "10.999"}, "rent_usd"),
        ({"rent_usd": "1e999999999"}, "rent_usd"),
        ({"rent_usd": "-5"}, "rent_usd"),
        ({"bathrooms": "nan"}, "bathrooms"),
        ({"source_checked_at": "0001-01-01T00:00:00+14:00"}, "source_checked_at"),
        ({"rent_period": None}, "rent_period"),
        ({"rent_period": "semester"}, "rent_period"),
        ({"source_url": None}, "source_url"),
        ({"source_url": "javascript:alert(1)"}, "source_url"),
        ({"source_url": "https://user:pw@example.com"}, "source_url"),
        ({"source_checked_at": None}, "source_checked_at"),
        ({"source_checked_at": "2099-01-01"}, "source_checked_at"),
        ({"source_checked_at": "12/24/2026"}, "source_checked_at"),
        ({"campus_id": "hogwarts"}, "campus_id"),
        ({"campus_id": None}, None),
        ({"latitude": 91, "longitude": 0}, "latitude"),
        ({"latitude": 40}, None),
        ({"housing_type": "shared_apartment"}, None),
        ({"rent_scope": "whole_unit"}, None),
        ({"image_url": "https://example.com/a.jpg"}, None),
        ({"title": True}, "title"),
        ({"surprise": "x"}, "surprise"),
    ],
)
def test_bad_rows_are_reported_and_nothing_is_stored(imported, change, field):
    response = upload_rows(imported, ROW, {**ROW, **change})
    assert response.status_code == 422
    (error,) = response.json()["detail"]["errors"]
    assert (error["row"], error["field"]) == (2, field)
    assert search(imported)["coverage"] == "none"


@pytest.mark.parametrize(
    ("content", "type_", "status"),
    [
        (b"", "text/csv", 422),
        (b'title,rent_usd\n"unclosed', "text/csv", 422),
        (b"title,rent_usd\nonly one value", "text/csv", 422),
        (b"title,title\na,b", "text/csv", 422),
        (b"title,price\na,1", "text/csv", 422),
        (b"{not json", "application/json", 422),
        (b'{"title": "x"}', "application/json", 422),
        (b"[" * 100_000, "application/json", 422),
        (b"MZ\x90\x00\x03\x00", "text/csv", 422),
        (b"\x7fELF\x00\x00", "application/json", 422),
        (b"PK\x03\x04", "application/zip", 415),
        (SAMPLE, "text/plain", 415),
        (b"a" * 1_000_001, "text/csv", 413),
    ],
)
def test_malformed_files_are_rejected(imported, content, type_, status):
    assert upload(imported, content, type_).status_code == status


def test_row_limit(imported):
    rows = [{**ROW, "external_id": str(n)} for n in range(501)]
    assert upload_rows(imported, *rows).status_code == 422
    assert upload_rows(imported, *rows[:500]).json()["stored"] == 500


def test_permission_and_source_name_are_required(imported):
    assert upload_rows(imported, ROW, permission_confirmed=False).status_code == 422
    assert upload_rows(imported, ROW, source_name="!!!").status_code == 422


def test_import_is_local_and_imported_mode_only(imported, monkeypatch):
    remote = TestClient(app, base_url="http://localhost", client=("203.0.113.9", 1))
    rebound = TestClient(app, base_url="http://evil.example", client=("127.0.0.1", 1))
    assert upload(remote, SAMPLE).status_code == 403
    assert upload(rebound, SAMPLE).status_code == 403
    proxied = imported.post(
        "/api/import/listings",
        params={"source_name": "x", "permission_confirmed": True},
        content=SAMPLE,
        headers={"Content-Type": "text/csv", "X-Forwarded-For": "203.0.113.9"},
    )
    assert proxied.status_code == 403
    monkeypatch.setenv("LISTING_MODE", "demo")
    get_settings.cache_clear()
    assert upload(imported, SAMPLE).status_code == 403


def test_unreadable_storage_is_an_error_not_an_empty_result(imported):
    get_settings().database_path.write_bytes(b"this is not a database" * 100)
    data = search(imported)
    assert data["coverage"] == "unknown"
    assert data["errors"][0]["code"] == "storage"
    assert data["matches"] == data["incomplete"] == []


def test_corrupt_row_is_reported(imported):
    upload_rows(imported, ROW)
    with sqlite3.connect(get_settings().database_path) as db:
        db.execute("UPDATE listings SET data = '{}'")
    db.close()
    assert search(imported)["coverage"] == "unknown"
