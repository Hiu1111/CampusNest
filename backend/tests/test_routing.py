"""The routing adapter against simulated responses shaped like the published contract."""

import sqlite3
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime

import httpx
import pytest
from pydantic import ValidationError

from app.config import Settings
from app.models.schemas import Campus, SearchPreferences
from app.repositories.campuses import CatalogCampusProvider
from app.repositories.database import SCHEMA_VERSION, Database
from app.repositories.listings import ListingRepository
from app.services.providers.base import ProviderResult
from app.services.providers.imported import ImportedProvider
from app.services.providers.remote import RemoteClient, RemoteLimits
from app.services.routing import CACHE_SECONDS, TransitousRouter, next_tuesday
from app.services.search import run_search
from tests.test_dedup import home

TANDON = CatalogCampusProvider().get("nyu-tandon")
NOW = datetime(2026, 12, 25, 18, 0, tzinfo=UTC).timestamp()  # a Friday


def located(id, lat=40.69, lon=-73.98, **extra):
    return home(id, latitude=lat, longitude=lon, location_precision="exact", **extra)


class Fake:
    """A router wired to a scripted server and a clock that tests can move."""

    def __init__(self, tmp_path):
        self.now = NOW
        self.calls = []
        self.reply = lambda request: httpx.Response(500)
        self.database = Database(tmp_path / "routes.db")
        http = httpx.Client(
            transport=httpx.MockTransport(self._handle), base_url="https://routes.example"
        )
        client = RemoteClient(
            "transitous",
            http,
            self.database,
            RemoteLimits(requests_per_month=100, max_attempts=2),
            label="travel time service",
            clock=lambda: self.now,
            sleep=self._sleep,
        )
        self.router = TransitousRouter(client, self.database, clock=lambda: self.now)

    def _handle(self, request):
        self.calls.append(request)
        return self.reply(request)

    def _sleep(self, seconds):
        self.now += seconds

    def answer(self, body):
        self.reply = lambda request: httpx.Response(200, json=body)

    def get(self, *homes, mode="walking"):
        return self.router.commutes(list(homes), TANDON, mode)


@pytest.fixture
def fake(tmp_path):
    return Fake(tmp_path)


def test_walking_request_and_result(fake):
    fake.answer([{"duration": 601.0, "distance": 812.4}, {}])
    result = fake.get(located("a"), located("b", 40.7, -73.99))
    (request,) = fake.calls
    assert request.url.path == "/api/v1/one-to-many"
    assert request.url.params["mode"] == "WALK"
    assert request.url.params["arriveBy"] == "true"
    assert request.url.params["one"] == "40.69437;-73.98675"
    assert request.url.params["many"] == "40.69000;-73.98000,40.70000;-73.99000"

    a, b = result.commutes["a"], result.commutes["b"]
    assert (a.estimated_minutes, a.distance_meters) == (11, 812)  # rounded up
    assert (a.method, a.provider, a.status) == ("routing_service", "Transitous", "available")
    assert a.calculated_at is not None
    assert (b.estimated_minutes, b.unavailable_reason) == (None, "no_route")


def test_driving_says_it_ignores_traffic(fake):
    fake.answer([{"duration": 300}])
    commute = fake.get(located("a"), mode="driving").commutes["a"]
    assert fake.calls[0].url.params["mode"] == "CAR"
    assert "Without traffic" in commute.assumption


def test_transit_takes_the_fastest_ride_or_the_walk(fake):
    fake.answer(
        {
            "street_durations": [{"duration": 3000}, {"duration": 240}, {}],
            "transit_durations": [
                [{"duration": 1500, "transfers": 0}, {"duration": 1260, "transfers": 1}],
                [{"duration": 600, "transfers": 0}],
                [],
            ],
        }
    )
    result = fake.get(
        located("ride"), located("walk", 40.694), located("none", 40.6), mode="transit"
    )
    ride, walk, none = (result.commutes[k] for k in ("ride", "walk", "none"))
    assert ride.estimated_minutes == 21
    assert ride.assumption == "Arriving by 9:00 AM on Tue, Dec 29"
    assert fake.calls[0].url.params["time"] == "2026-12-29T14:00:00Z"
    assert (walk.estimated_minutes, walk.assumption) == (4, "Walking the whole way is fastest")
    assert (walk.walk_only, ride.walk_only, none.walk_only) == (True, False, False)
    assert (none.estimated_minutes, none.unavailable_reason) == (None, "no_route")


@pytest.mark.parametrize(
    ("now", "zone", "expected"),
    [
        ("2026-12-29T05:00:00+00:00", "America/New_York", "2027-01-05T09:00:00-05:00"),
        ("2026-12-29T03:00:00+00:00", "America/New_York", "2026-12-29T09:00:00-05:00"),
        ("2027-07-01T12:00:00+00:00", "America/Los_Angeles", "2027-07-06T09:00:00-07:00"),
    ],
)
def test_next_tuesday_uses_campus_time(now, zone, expected):
    campus = Campus.model_validate({**TANDON.model_dump(), "timezone": zone})
    assert next_tuesday(datetime.fromisoformat(now).timestamp(), campus).isoformat() == expected


def test_neighborhood_coordinates_are_disclosed(fake):
    fake.answer([{"duration": 60}])
    area = home("a", latitude=40.69, longitude=-73.98, location_precision="area")
    assert "middle of the area" in fake.get(area).commutes["a"].assumption


def test_home_without_coordinates_is_unknown_and_costs_no_request(fake):
    result = fake.get(home("a"))
    assert result.commutes["a"].unavailable_reason == "no_location"
    assert fake.calls == []


def test_routes_are_saved_by_mode_and_expire(fake):
    fake.answer([{"duration": 60}])
    fake.get(located("a"))
    assert fake.get(located("a")).commutes["a"].estimated_minutes == 1
    assert len(fake.calls) == 1
    fake.get(located("a"), located("b", 40.7))  # only the new home is requested
    assert fake.calls[1].url.params["many"] == "40.70000;-73.98000"
    fake.get(located("a"), mode="driving")
    assert len(fake.calls) == 3
    fake.now += CACHE_SECONDS + 1
    fake.get(located("a"))
    assert len(fake.calls) == 4


def test_only_twenty_homes_are_routed_per_search(fake):
    fake.answer([{"duration": 60}] * 20)
    homes = [located(f"h{n:02d}", 40.6 + n / 1000) for n in range(23)]
    commutes = fake.get(*homes).commutes
    assert len(commutes) == 23
    assert [c.unavailable_reason for c in commutes.values()].count("over_limit") == 3


@pytest.mark.parametrize(
    ("status", "code"),
    [(429, "rate_limited"), (500, "bad_response"), (403, "auth"), (404, "bad_response")],
)
def test_service_failure_is_reported_not_hidden(fake, status, code):
    fake.reply = lambda request: httpx.Response(status)
    result = fake.get(located("a"))
    assert result.errors[0].code == code
    assert "travel time service" in result.errors[0].message
    assert result.commutes["a"].unavailable_reason == "service_error"
    assert result.commutes["a"].estimated_minutes is None


@pytest.mark.parametrize(
    "body",
    [
        [],
        {},
        [{"duration": "soon"}],
        [{"duration": -5}],
        [{"duration": True}],
        [None],
        [{"duration": 60}, {"duration": 60}],
        "text",
    ],
)
def test_unreadable_routes_are_errors(fake, body):
    fake.answer(body)
    result = fake.get(located("a"))
    assert result.errors[0].code == "bad_response"
    assert result.commutes["a"].estimated_minutes is None


def test_a_failure_is_not_saved(fake):
    fake.get(located("a"))
    fake.answer([{"duration": 60}])
    assert fake.get(located("a")).commutes["a"].estimated_minutes == 1


def test_search_ranks_routed_homes_and_drops_long_trips(fake):
    fake.answer([{"duration": 600}, {"duration": 1200}, {"duration": 1801}, {}])
    known = {"mandatory_monthly_fees_cents": 0}
    homes = [
        located("far", 40.60, title="1", address="1 A St", rent_cents=100_000, **known),
        located("near", 40.61, title="2", address="2 A St", rent_cents=90_000, **known),
        located("over", 40.62, title="3", address="3 A St", rent_cents=110_000, **known),
        located("lost", 40.63, title="4", address="4 A St", rent_cents=120_000, **known),
        located("pricey", 40.64, title="5", address="5 A St", rent_cents=900_000, **known),
    ]

    class Provider(ImportedProvider):
        def listings_for_campus(self, campus):
            return ProviderResult(homes)

    provider = Provider(ListingRepository(fake.database), fake.router)
    data = run_search(
        TANDON, SearchPreferences(campus_id=TANDON.id, travel_mode="walking"), provider
    )
    assert [r.listing.id for r in data.matches] == ["near", "far"]
    assert [r.listing.id for r in data.incomplete] == ["lost"]
    assert data.excluded == {"over_budget": 1, "over_commute": 1}
    # The home already over budget is never sent to the routing service.
    assert fake.calls[0].url.params["many"].count(";") == 4


def test_transitous_needs_a_contact(monkeypatch):
    monkeypatch.setenv("ROUTING_PROVIDER", "transitous")
    monkeypatch.setenv("ROUTING_CONTACT", "")
    with pytest.raises(ValidationError, match="ROUTING_CONTACT"):
        Settings()


def test_a_phase_2_database_is_upgraded_in_place(tmp_path):
    path = tmp_path / "old.db"
    database = Database(path)
    with database.connect() as db:
        db.execute("INSERT INTO listings VALUES ('x', 'p', NULL, NULL, NULL, 't', '{}')")
        db.execute("DROP TABLE routes")
    raw = sqlite3.connect(path)
    raw.execute("PRAGMA user_version = 1")
    raw.close()
    with database.connect() as db:
        assert db.execute("SELECT COUNT(*) FROM routes").fetchone()[0] == 0
        assert db.execute("SELECT id FROM listings").fetchone()[0] == "x"
        assert db.execute("PRAGMA user_version").fetchone()[0] == SCHEMA_VERSION


def test_repeating_a_search_never_looks_up_the_next_twenty(fake):
    fake.answer([{"duration": 60}] * 20)
    homes = [located(f"h{n:02d}", 40.6 + n / 1000) for n in range(45)]
    first = fake.get(*homes).commutes
    assert fake.get(*homes).commutes == first
    assert len(fake.calls) == 1
    # A home outside this shortlist still uses a route saved by another search.
    fake.answer([{"duration": 120}])
    fake.get(homes[30])
    assert fake.get(*homes).commutes["h30"].estimated_minutes == 2
    assert len(fake.calls) == 2


def test_homes_at_one_address_share_one_lookup(fake):
    fake.answer([{"duration": 60}, {}])
    result = fake.get(located("a"), located("b"), located("c", 40.7)).commutes
    assert fake.calls[0].url.params["many"].count(";") == 2
    assert result["a"].estimated_minutes == result["b"].estimated_minutes == 1
    assert result["c"].unavailable_reason == "no_route"


def test_simultaneous_searches_share_one_lookup(fake):
    fake.answer([{"duration": 60}])
    with ThreadPoolExecutor(8) as pool:
        found = list(pool.map(lambda _: fake.get(located("a")), range(8)))
    assert {r.commutes["a"].estimated_minutes for r in found} == {1}
    assert len(fake.calls) == 1


def test_a_place_with_no_route_is_not_asked_about_again(fake):
    fake.answer({"street_durations": [{}], "transit_durations": [[]]})
    for _ in range(3):
        commute = fake.get(located("a"), mode="transit").commutes["a"]
        assert (commute.estimated_minutes, commute.unavailable_reason) == (None, "no_route")
    assert len(fake.calls) == 1


def test_unknown_commutes_are_not_scored_and_known_ones_are_provisional(fake):
    fake.answer([{"duration": 600}, {}])
    homes = [
        located("routed", 40.690, title="1", address="1 A St", rent_cents=100_000),
        located("lost", 40.691, title="2", address="2 A St", rent_cents=120_000),
    ]

    class Provider(ImportedProvider):
        def listings_for_campus(self, campus):
            return ProviderResult(homes)

    provider = Provider(ListingRepository(fake.database), fake.router)
    prefs = SearchPreferences(campus_id=TANDON.id, travel_mode="walking")
    data = run_search(TANDON, prefs, provider)
    assert data.matches == []
    scored = {r.listing.id: r.score is not None for r in data.provisional + data.incomplete}
    assert scored == {"routed": True, "lost": False}


def test_the_daily_limit_cannot_be_set_near_transitous_own(monkeypatch):
    monkeypatch.setenv("ROUTING_DAILY_LIMIT", "501")
    with pytest.raises(ValidationError, match="routing_daily_limit"):
        Settings()


OAKLAND = CatalogCampusProvider().get("northeastern-oakland")
HARTFORD = CatalogCampusProvider().get("uconn-hartford")


def test_driving_goes_to_the_gate_when_cars_cannot_reach_the_campus_point(fake):
    # Seen live on 2026-12-25: every drive to the Oakland campus point had no route.
    fake.answer([{"duration": 300}])
    commute = fake.router.commutes([located("a", 37.78, -122.2)], OAKLAND, "driving").commutes["a"]
    assert fake.calls[0].url.params["one"] == "37.78284;-122.18703"
    assert commute.assumption == "Without traffic or parking, to the Richards Road gate"
    fake.router.commutes([located("a", 37.78, -122.2)], OAKLAND, "walking")
    assert fake.calls[1].url.params["one"] == "37.77991;-122.18347"


def test_long_walks_are_compared_with_transit(fake):
    # Seen live in Hartford: a 105 minute ride offered for a 31 minute walk.
    fake.answer(
        {
            "street_durations": [{"duration": 1860}],
            "transit_durations": [[{"duration": 6300, "transfers": 1}]],
        }
    )
    assert fake.get(located("a"), mode="transit").commutes["a"].estimated_minutes == 31
    assert fake.calls[0].url.params["maxDirectTime"] == "7200"


@pytest.mark.parametrize(("campus", "status"), [(HARTFORD, "incomplete"), (TANDON, None)])
def test_missing_bus_schedules_never_rule_a_home_out(fake, campus, status):
    fake.answer({"street_durations": [{"duration": 2400}], "transit_durations": [[]]})

    class Provider(ImportedProvider):
        def listings_for_campus(self, campus):
            return ProviderResult([located("a", rent_cents=100_000)])

    provider = Provider(ListingRepository(fake.database), fake.router)
    data = run_search(campus, SearchPreferences(campus_id=campus.id), provider)
    if status is None:
        assert data.excluded == {"over_commute": 1}
    else:
        (result,) = data.incomplete
        assert result.commute.estimated_minutes is None
        assert (result.commute.unavailable_reason, result.score) == ("no_route", None)
        assert data.excluded == {}
