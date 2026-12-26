import json
import re
from zoneinfo import ZoneInfo

import pytest

from app.repositories.campuses import (
    FIXTURES,
    CatalogCampusProvider,
    campuses_mentioned,
    find_campuses,
)
from tests.test_api import client

CAMPUSES = CatalogCampusProvider()


def names(found):
    return [f"{c.university_name} / {c.campus_name}" for c in found]


def test_the_federal_list_is_complete_and_well_formed():
    rows = json.loads((FIXTURES / "universities.json").read_text())
    assert len(rows) > 3_900
    assert len({r["unitid"] for r in rows}) == len(rows)
    assert {r["state"] for r in rows} >= set("AK AL CA CT DC FL HI MA NY PR TX WY".split())
    for zone in {r["timezone"] for r in rows}:
        ZoneInfo(zone)
    for r in rows:
        assert r["name"] and r["city"] and -180 <= r["lon"] <= 180 and -15 <= r["lat"] <= 72
        assert r["website"] is None or re.fullmatch(r"[a-z0-9.-]+", r["website"])


def test_schools_checked_by_hand_are_not_listed_twice():
    for name in ("New York University", "University of Connecticut"):
        ids = [c.id for c in find_campuses(name) if c.university_name == name]
        assert ids and not any(i.startswith("ipeds-") for i in ids)


@pytest.mark.parametrize(
    ("query", "first", "city"),
    [
        ("ucsd", "University of California, San Diego", "La Jolla"),
        ("UC San Diego", "University of California, San Diego", "La Jolla"),
        ("MIT", "Massachusetts Institute of Technology", "Cambridge"),
        ("georgia tech", "Georgia Institute of Technology", "Atlanta"),
        ("stanford", "Stanford University", "Stanford"),
        ("michigan ann arbor", "University of Michigan, Ann Arbor", "Ann Arbor"),
    ],
)
def test_the_likeliest_school_comes_first(query, first, city):
    found = find_campuses(query)
    assert (found[0].university_name, found[0].city) == (first, city)


def test_initials_two_schools_share_put_both_first():
    assert {c.city for c in find_campuses("usc")[:2]} == {"Los Angeles", "Columbia"}


@pytest.mark.parametrize(
    ("id", "lat", "lon"),
    [  # looked up separately, in OpenStreetMap
        ("ipeds-110680", 32.880, -117.234),
        ("ipeds-123961", 34.022, -118.285),
        ("ipeds-166683", 42.360, -71.094),
    ],
)
def test_coordinates_are_on_campus(id, lat, lon):
    campus = CAMPUSES.get(id)
    assert campus.latitude == pytest.approx(lat, abs=0.01)
    assert campus.longitude == pytest.approx(lon, abs=0.01)


@pytest.mark.parametrize(
    ("words", "count"),
    [
        ("near NYU", 2),
        ("near NYU in Manhattan", 1),
        ("NYU's Tandon campus", 1),
        ("I go to Harvard", 3),
        ("harvard medical school", 1),
        ("grad student at USC", 2),  # Southern California or South Carolina
        ("Boston University", 2),
        ("places near Boston", 0),
        ("only homes in Princeton", 0),
        ("the three best homes", 0),
    ],
)
def test_a_sentence_never_settles_a_doubt(words, count):
    assert len(campuses_mentioned(words)) == count


def test_search_is_capped_and_says_how_many_matched():
    data = client.get("/api/campuses", params={"q": "university"}).json()
    assert len(data["candidates"]) == 20 < data["total"]


def test_one_campus_by_id():
    campus = client.get("/api/campuses/ipeds-110680").json()
    assert campus["address"] and campus["website"] == "ucsd.edu"
    assert client.get("/api/campuses/nope").status_code == 404


def test_transit_is_only_trusted_where_it_was_checked():
    assert CAMPUSES.get("nyu-tandon").local_transit_data is True
    assert CAMPUSES.get("ipeds-110680").local_transit_data is None
    assert CAMPUSES.get("ipeds-100751").local_transit_data is False  # Alabama
