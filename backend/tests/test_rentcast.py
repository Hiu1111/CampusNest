"""The RentCast adapter against simulated responses shaped like its published schema.

Every record here is invented. No test can reach the real service: see conftest.py.
"""

import logging
import threading

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings, get_settings
from app.main import app
from app.models.schemas import SearchPreferences
from app.repositories.campuses import CatalogCampusProvider
from app.repositories.database import Database
from app.services.providers import get_listing_provider
from app.services.providers.rentcast import DAY, RentCastProvider, limits, normalize
from app.services.providers.remote import QUOTA_WINDOW_SECONDS, RemoteClient
from app.services.routing import NoRouter
from app.services.search import run_search

CAMPUSES = CatalogCampusProvider()
TANDON = CAMPUSES.get("nyu-tandon")
KEY = "test-key-not-real-0123456789"

ROW = {
    "id": "1-Test-St,-Apt-2,-Brooklyn,-NY-11201",
    "formattedAddress": "1 Test St, Apt 2, Brooklyn, NY 11201",
    "addressLine1": "1 Test St",
    "addressLine2": "Apt 2",
    "latitude": 40.69,
    "longitude": -73.98,
    "propertyType": "Apartment",
    "bedrooms": 2,
    "bathrooms": 1.5,
    "hoa": {"fee": 45},
    "status": "Active",
    "price": 2200,
    "listedDate": "2026-12-01T00:00:00.000Z",
    "lastSeenDate": "2026-12-24T03:49:20.620Z",
    "mlsName": "TestMLS",
    "mlsNumber": "42",
    "listingAgent": {"name": "Test Agent", "phone": "5555550111", "email": "a@example.com"},
    "listingOffice": {
        "name": "Test Realty",
        "phone": "5555550100",
        "website": "https://office.example",
    },
}


class Fake:
    def __init__(self, tmp_path, monthly_limit=40):
        self.now = 1_798_200_000.0
        self.calls = []
        self.reply = lambda request: httpx.Response(200, json=[ROW])
        self.path = tmp_path / "rentcast.db"
        self.monthly_limit = monthly_limit
        self.restart()

    def restart(self):
        http = httpx.Client(
            transport=httpx.MockTransport(self._handle), base_url="https://rentcast.example"
        )
        client = RemoteClient(
            "rentcast",
            http,
            Database(self.path),
            limits(self.monthly_limit),
            label="RentCast listing service",
            empty_on_404=True,
            clock=lambda: self.now,
            sleep=self._sleep,
        )
        self.provider = RentCastProvider(client, NoRouter(), CAMPUSES)

    def _handle(self, request):
        self.calls.append(request)
        return self.reply(request)

    def _sleep(self, seconds):
        self.now += seconds

    def answer(self, status, body=None):
        self.reply = lambda request: httpx.Response(status, json=body)

    def get(self, campus=TANDON):
        return self.provider.listings_for_campus(campus)


@pytest.fixture
def fake(tmp_path):
    return Fake(tmp_path)


def test_a_record_is_normalized_without_filling_gaps():
    home = normalize(ROW)
    assert home.title == "2-bedroom apartment, 1 Test St Apt 2"
    assert (home.housing_type, home.rent_scope) == ("entire_home", "whole_unit")
    assert (home.rent_cents, home.rent_period, home.bedrooms) == (220_000, "month", 2)
    assert home.listing_status == "listed"
    assert home.listed_on.isoformat() == "2026-12-01"
    assert home.source_checked_at.isoformat() == "2026-12-24T03:49:20.620000+00:00"
    assert (home.listed_by, home.contact_phone) == ("Test Realty", "5555550100")
    assert home.contact_url == "https://office.example"
    assert home.mls_number == "TestMLS 42"
    # RentCast has none of these, so they stay unknown. The HOA fee isn't a renter's fee.
    assert home.source_url is None
    assert home.mandatory_monthly_fees_cents is None
    assert home.utilities_cents is None
    assert home.one_time_fees_cents is None
    assert home.available_from is None
    assert home.image_url is None
    assert "a@example.com" not in home.model_dump_json()


def test_studio_and_unknown_bedrooms():
    assert normalize({**ROW, "bedrooms": 0}).housing_type == "studio"
    home = normalize({**ROW, "bedrooms": None, "propertyType": None})
    assert (home.bedrooms, home.title) == (None, "Home, 1 Test St Apt 2")


@pytest.mark.parametrize(
    "change",
    [
        {"price": None},
        {"price": 0},
        {"price": -5},
        {"price": "2200"},
        {"price": True},
        {"price": 1e300},
        {"id": None},
        {"formattedAddress": " "},
        {"lastSeenDate": None},
        {"lastSeenDate": "yesterday"},
        {"lastSeenDate": "0001-01-01T00:00:00Z"},
        {"status": "Pending"},
        {"latitude": 95},
    ],
)
def test_unusable_records_are_left_out_and_counted(fake, change):
    fake.answer(200, [ROW, {**ROW, "id": "other", **change}])
    result = fake.get()
    assert len(result.listings) == 1
    assert any("1 left out" in note for note in result.notes)


# The cases below are shapes seen in real RentCast data on 2026-12-25.


def test_a_whole_buildings_bedroom_count_is_unknown():
    assert normalize({**ROW, "bedrooms": 18}).bedrooms is None
    assert normalize({**ROW, "bedrooms": 7}).bedrooms == 7


def test_a_room_is_not_called_an_entire_home():
    room = normalize({**ROW, "addressLine2": "Rm 4", "bedrooms": 1})
    assert (room.housing_type, room.rent_scope) == ("private_room", "per_person")
    assert room.title == "Room, 1 Test St Rm 4"


def test_a_tiny_home_with_many_bedrooms_may_be_one_room(fake):
    row = {**ROW, "bedrooms": 6, "squareFootage": 80, "price": 1310}
    fake.answer(200, [row])
    home = fake.get().listings[0]
    assert (home.rent_scope, home.bedrooms) == ("unknown", 6)
    prefs = SearchPreferences(campus_id="nyu-tandon")
    [result] = run_search(TANDON, prefs, fake.provider).incomplete
    assert "rent_scope_unknown" in result.reason_codes
    assert "entire home or one room" in result.explanation
    assert normalize({**ROW, "squareFootage": 700}).rent_scope == "whole_unit"


def test_rent_far_below_nearby_small_homes_may_be_one_room(fake):
    studios = [{**ROW, "id": f"s{i}", "bedrooms": 0, "price": 3000} for i in range(10)]
    cheap = {**ROW, "id": "cheap", "price": 1400}
    fine = {**ROW, "id": "fine", "price": 1600}

    def scopes(rows):
        fake.path.unlink(missing_ok=True)
        fake.restart()
        fake.answer(200, rows)
        return {x.external_id: x.rent_scope for x in fake.get().listings}

    assert scopes([*studios, cheap, fine])["cheap"] == "unknown"
    assert scopes([*studios, cheap, fine])["fine"] == "whole_unit"
    lone = {**cheap, "bedrooms": 1}  # seen live: a $519 one-bedroom ranked first
    assert scopes([*studios, lone])["cheap"] == "unknown"
    assert scopes([*studios[:9], cheap])["cheap"] == "whole_unit"  # too few to compare with


def test_an_office_is_left_out_but_an_apartment_missing_its_bathrooms_is_not(fake):
    empty = {**ROW, "bedrooms": 0, "bathrooms": None}
    office = {**empty, "id": "office", "propertyType": "Single Family"}
    shop = {**ROW, "id": "shop", "addressLine2": "Unit Commercial"}
    fake.answer(200, [empty, office, shop])
    assert [x.external_id for x in fake.get().listings] == [ROW["id"]]


def test_a_home_repeated_under_another_town_name_is_shown_once(fake):
    def at(address, id, **more):
        return {**ROW, "id": id, "formattedAddress": address, **more}

    rows = [
        at("7 Test Ave, Unit 3, Cos Cob, CT 06807", "a", lastSeenDate="2026-12-20T00:00:00Z"),
        at("7 Test Ave, Apt 3, Greenwich, CT 06830", "b"),
        at("7 Test Ave, Apt 4, Greenwich, CT 06830", "another unit"),
        at("7 Test Ave, Apt 3, Greenwich, CT 06830", "another rent", price=2300),
        at("7 Test Ave, Apt 3, Hartford, CT 06103", "another place", latitude=41.76),
    ]
    fake.answer(200, rows)
    result = fake.get()
    assert [x.external_id for x in result.listings] == [
        "b", "another unit", "another rent", "another place"
    ]  # fmt: skip
    assert any(note.startswith("1 repeated") for note in result.notes)


@pytest.mark.parametrize(
    "website", ["javascript:alert(1)", "office.example", "https://a@b.example", "http://[", 7]
)
def test_unsafe_contact_links_are_dropped(website):
    office = {**ROW["listingOffice"], "website": website}
    assert normalize({**ROW, "listingOffice": office}).contact_url is None


def test_request_sends_the_campus_and_nothing_about_the_user(fake):
    fake.get()
    (request,) = fake.calls
    assert request.url.path == "/v1/listings/rental/long-term"
    assert dict(request.url.params) == {
        "latitude": "40.69437",
        "longitude": "-73.98675",
        "radius": "1",
        "status": "Active",
        "limit": "500",
        "offset": "0",
    }


def test_one_request_serves_every_search_for_a_week_and_survives_restarts(fake):
    for budget in (100_000, 200_000, 300_000):
        prefs = SearchPreferences(campus_id=TANDON.id, max_monthly_budget_cents=budget)
        run_search(TANDON, prefs, fake.provider)
    fake.now += 6 * DAY
    fake.restart()
    fake.get()
    assert len(fake.calls) == 1
    fake.now += 2 * DAY
    fake.get()
    assert len(fake.calls) == 2


def test_simultaneous_searches_share_one_request(fake):
    def slow(request):
        threading.Event().wait(0.05)
        return httpx.Response(200, json=[ROW])

    fake.reply = slow
    threads = [threading.Thread(target=fake.get) for _ in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert len(fake.calls) == 1


def test_a_full_page_never_triggers_a_second_request(fake):
    fake.answer(200, [{**ROW, "id": str(n)} for n in range(500)])
    result = fake.get()
    assert len(fake.calls) == 1
    assert any("at most 500" in note for note in result.notes)


def test_limit_is_never_passed_in_any_31_days(tmp_path):
    fake = Fake(tmp_path, monthly_limit=5)
    sent = []
    fake.reply = lambda request: (sent.append(fake.now), httpx.Response(500))[1]
    # A search every hour for four months, across campuses and restarts, all of them failing.
    for step in range(3000):
        fake.now += 3600
        fake.get(CAMPUSES.find("")[step % 7])
        if step % 50 == 0:
            fake.restart()
    assert len(sent) > 5
    for start in sent:
        assert sum(start <= t < start + QUOTA_WINDOW_SECONDS for t in sent) <= 5


def test_when_the_limit_is_reached_saved_listings_are_shown_with_their_real_age(tmp_path):
    fake = Fake(tmp_path, monthly_limit=1)
    fetched = fake.get().fetched_at
    fake.now += 8 * DAY
    result = fake.get()
    assert len(fake.calls) == 1
    assert len(result.listings) == 1
    assert result.errors[0].code == "quota"
    assert result.fetched_at == fetched
    # Without a saved copy there is only the error, never demo data.
    other = fake.get(CAMPUSES.get("uconn-storrs"))
    assert (other.listings, other.errors[0].code) == ([], "quota")
    assert len(fake.calls) == 1


def test_a_zero_limit_sends_nothing(tmp_path):
    fake = Fake(tmp_path, monthly_limit=0)
    assert fake.get().errors[0].code == "quota"
    assert fake.calls == []


def test_nothing_is_sent_if_requests_cannot_be_counted(fake, tmp_path):
    fake.path = tmp_path  # a folder, so SQLite can't open it
    fake.restart()
    assert fake.get().errors[0].code == "storage"
    assert fake.calls == []


@pytest.mark.parametrize(
    ("status", "code"), [(429, "rate_limited"), (500, "bad_response"), (504, "bad_response")]
)
def test_failures_are_not_retried_for_five_minutes(fake, status, code):
    fake.answer(status)
    assert [fake.get().errors[0].code for _ in range(3)] == [code] * 3
    assert len(fake.calls) == 1
    fake.now += 301
    fake.answer(200, [ROW])
    assert len(fake.get().listings) == 1


@pytest.mark.parametrize("status", [401, 403])
def test_a_refused_key_is_not_tried_again_until_restart(fake, status):
    fake.answer(status, {"error": "billing/subscription-inactive"})
    fake.get()
    fake.now += 5 * DAY
    assert fake.get().errors[0].code == "auth"
    assert len(fake.calls) == 1


def test_no_results_is_empty_not_an_error(fake):
    fake.answer(404, {"status": 404})
    result = fake.get()
    assert (result.listings, result.errors) == ([], [])
    fake.get()
    assert len(fake.calls) == 1
    prefs = SearchPreferences(campus_id=TANDON.id)
    assert run_search(TANDON, prefs, fake.provider).coverage == "none"


def test_looking_up_one_listing_never_costs_a_request(fake):
    assert fake.provider.find_listings({"rentcast-x"}) == []
    assert fake.calls == []
    found = fake.get().listings[0]
    assert fake.provider.find_listings({found.id}) == [found]
    assert len(fake.calls) == 1


def test_search_reports_unknowns_instead_of_a_score(fake):
    prefs = SearchPreferences(campus_id=TANDON.id, max_monthly_budget_cents=250_000)
    data = run_search(TANDON, prefs, fake.provider)
    assert data.source_mode == "rentcast"
    assert data.matches == []
    (result,) = data.incomplete
    assert result.score is None
    assert {"fees_unknown", "commute_unknown"} <= set(result.reason_codes)
    assert data.source_fetched_at is not None


# --- key handling ---


@pytest.fixture
def live(monkeypatch):
    monkeypatch.setenv("LISTING_MODE", "rentcast")
    monkeypatch.setenv("RENTCAST_API_KEY", KEY)
    get_settings.cache_clear()


@pytest.mark.parametrize("key", ["", "short", "has a space in the middle"])
def test_startup_fails_without_a_usable_key_and_never_prints_it(monkeypatch, key):
    monkeypatch.setenv("LISTING_MODE", "rentcast")
    monkeypatch.setenv("RENTCAST_API_KEY", key)
    with pytest.raises(ValidationError, match="RENTCAST_API_KEY") as failure:
        Settings()
    assert not key or key not in str(failure.value)


def test_other_startup_errors_do_not_print_the_key(monkeypatch, live):
    monkeypatch.setenv("RENTCAST_MONTHLY_LIMIT", "51")
    with pytest.raises(ValidationError, match="rentcast_monthly_limit") as failure:
        Settings()
    assert KEY not in str(failure.value)


def test_key_is_sent_in_a_header_and_appears_nowhere_else(live, monkeypatch, caplog):
    seen = []

    def handle(self, request):
        seen.append(request)
        return httpx.Response(200, json=[ROW])

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", handle)
    caplog.set_level(logging.DEBUG)
    client = TestClient(app)
    bodies = [
        client.get("/health").text,
        client.post("/api/search", json={"campus_id": TANDON.id}).text,
        client.get("/openapi.json").text,
    ]
    (request,) = seen
    assert request.url.scheme == "https"
    assert request.url.host == "api.rentcast.io"
    assert request.headers["X-Api-Key"] == KEY
    assert KEY not in str(request.url)
    assert all(KEY not in text for text in [*bodies, caplog.text, repr(get_settings())])
    assert KEY.encode() not in get_settings().rentcast_database_path.read_bytes()
    assert get_settings().rentcast_database_path != get_settings().database_path


def test_every_request_shares_one_client(live):
    assert get_listing_provider().client is get_listing_provider().client
