import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def search(**overrides):
    body = {"campus_id": "nyu-tandon", **overrides}
    response = client.post("/api/search", json=body)
    assert response.status_code == 200, response.text
    return response.json()


def ids(results):
    return [r["listing"]["id"] for r in results]


def campus_ids(q):
    return [c["id"] for c in client.get("/api/campuses", params={"q": q}).json()["candidates"]]


def test_health():
    assert client.get("/health").json() == {
        "status": "ok",
        "listing_mode": "demo",
        "ai_enabled": False,
    }


@pytest.mark.parametrize(
    ("query", "expected"),
    [
        ("NYU", ["nyu-tandon", "nyu-washington-square"]),
        ("n.y.u.", ["nyu-tandon", "nyu-washington-square"]),
        ("NYU Tandon School of Engineering", ["nyu-tandon"]),
        ("nyu manhattan", ["nyu-washington-square"]),
        ("uconn", ["uconn-storrs", "uconn-hartford", "uconn-stamford"]),
        ("Hogwarts", []),
        ("???", []),
    ],
)
def test_campus_lookup(query, expected):
    assert campus_ids(query) == expected


def test_empty_campus_query_lists_whole_catalog():
    assert len(campus_ids("")) == 7


def test_default_search_separates_matches_from_incomplete():
    data = search()
    assert data["source_mode"] == "demo"
    assert ids(data["matches"]) == ["demo-01", "demo-02", "demo-08"]
    assert ids(data["provisional"]) == ["demo-07"]  # fees unknown, commute known
    assert data["incomplete"] == []
    assert data["excluded"] == {"over_budget": 5, "over_commute": 1}
    assert data["duplicates_removed"] == 1


def test_budget_boundary_includes_mandatory_fees():
    # demo-06 is $1,750 rent + $75 fees = $1,825.
    at = search(max_monthly_budget_cents=182_500, housing_type="studio")
    below = search(max_monthly_budget_cents=182_499, housing_type="studio")
    assert ids(at["matches"]) == ["demo-06"]
    assert ids(below["matches"]) == []


def test_commute_boundary_and_travel_mode():
    assert "demo-01" in ids(search(max_commute_minutes=11)["matches"])
    assert "demo-01" not in ids(search(max_commute_minutes=10)["matches"])
    assert "demo-08" not in ids(search(travel_mode="walking")["matches"])


@pytest.mark.parametrize("kind", ["private_room", "studio", "shared_apartment"])
def test_housing_type_filter(kind):
    data = search(housing_type=kind, max_monthly_budget_cents=1_000_000)
    results = data["matches"] + data["provisional"] + data["incomplete"]
    assert results
    assert {r["listing"]["housing_type"] for r in results} == {kind}


def test_move_in_date_boundary():
    assert "demo-01" in ids(search(move_in_date="2027-01-15")["matches"])
    late = search(move_in_date="2027-01-14")
    assert "demo-01" not in ids(late["matches"] + late["provisional"] + late["incomplete"])
    assert late["excluded"]["available_too_late"] >= 1


def test_unknown_availability_is_unconfirmed_only_when_a_date_is_requested():
    assert "demo-18" in ids(search(campus_id="uconn-storrs")["matches"])
    dated = search(campus_id="uconn-storrs", move_in_date="2027-06-01")
    assert "demo-18" in ids(dated["provisional"])


def test_unknown_commute_is_never_a_match():
    data = search(campus_id="northeastern-boston")
    result = next(r for r in data["incomplete"] if r["listing"]["id"] == "demo-13")
    assert result["commute"]["estimated_minutes"] is None
    assert "commute_unknown" in result["reason_codes"]
    assert "demo-13" not in ids(data["matches"])


def test_unknown_utilities_stay_unknown():
    result = next(r for r in search()["matches"] if r["listing"]["id"] == "demo-02")
    assert result["listing"]["utilities_cents"] is None
    assert result["budget"]["unknown_recurring_items"] == ["utilities"]
    assert result["budget"]["known_recurring_cost_cents"] == 176_500


def test_min_bedrooms():
    data = search(min_bedrooms=2, max_monthly_budget_cents=500_000)
    assert ids(data["matches"]) == ["demo-09", "demo-21"]


def test_campus_without_listings_reports_no_coverage():
    data = search(campus_id="uconn-stamford")
    assert data["coverage"] == "none"
    assert data["matches"] == data["provisional"] == data["incomplete"] == []
    assert data["source_last_updated"] is None


def test_filters_can_exclude_everything_without_losing_coverage():
    data = search(max_monthly_budget_cents=10_000)
    assert data["coverage"] == "available"
    assert data["matches"] == data["provisional"] == data["incomplete"] == []
    assert data["excluded"] == {"over_budget": 10}


@pytest.mark.parametrize(
    "bad",
    [
        {"max_monthly_budget_cents": 0},
        {"max_commute_minutes": 500},
        {"travel_mode": "teleport"},
        {"housing_type": "castle"},
        {"move_in_date": "2027-02-30"},
        {"surprise": 1},
    ],
)
def test_invalid_preferences_are_rejected(bad):
    response = client.post("/api/search", json={"campus_id": "nyu-tandon", **bad})
    assert response.status_code == 422


def test_unknown_campus_is_404():
    assert client.post("/api/search", json={"campus_id": "nope"}).status_code == 404


def test_listing_detail():
    assert client.get("/api/listings/demo-01").json()["rent_cents"] == 145_000
    assert client.get("/api/listings/nope").status_code == 404


def test_demo_fixture_is_marked_and_has_no_links():
    for n in range(1, 21):
        row = client.get(f"/api/listings/demo-{n:02d}").json()
        assert row["source_kind"] == "demo"
        assert row["source_url"] is None
        assert row["image_url"] is None


def test_cors_allows_only_the_configured_origin():
    ok = client.get("/health", headers={"Origin": "http://localhost:5173"})
    other = client.get("/health", headers={"Origin": "https://evil.example"})
    assert ok.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert "access-control-allow-origin" not in other.headers
