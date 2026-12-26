import pytest

from app.models.schemas import SearchPreferences
from app.services.search import bedrooms_needed, calculate_budget, exclusion_reason, in_area, share
from tests.test_api import ids, search
from tests.test_dedup import home


def prefs(**extra):
    return SearchPreferences(campus_id="nyu-tandon", **extra)


def test_only_a_whole_home_is_split():
    fees = {"mandatory_monthly_fees_cents": 10_000}
    whole = home("a", rent_cents=300_000, rent_scope="whole_unit", **fees)
    split = calculate_budget(whole, "rent_and_fees", 3)
    assert split.known_recurring_cost_cents == 103_334  # $3,100 / 3, rounded up
    assert (split.split_between, split.unsplit_cost_cents) == (3, 310_000)

    room = whole.model_copy(update={"rent_scope": "per_person"})
    alone = calculate_budget(room, "rent_and_fees", 3)
    assert (alone.known_recurring_cost_cents, alone.split_between) == (310_000, 1)


def test_shares_never_add_up_to_less_than_the_rent():
    for people in range(1, 7):
        assert share(299_999, people) * people >= 299_999


def test_an_unclear_rent_is_shown_in_full_and_only_ruled_out_if_a_share_is_too_much():
    unclear = home("a", rent_cents=300_000, rent_scope="unknown", bedrooms=None)
    budget = calculate_budget(unclear, "rent_and_fees", 3)
    assert budget.known_recurring_cost_cents == 300_000 and budget.split_unclear
    ok = prefs(roommates=2, max_monthly_budget_cents=100_000)
    assert exclusion_reason(unclear, budget, ok) is None
    short = prefs(roommates=2, max_monthly_budget_cents=99_999)
    assert exclusion_reason(unclear, budget, short) == "over_budget"


@pytest.mark.parametrize(
    ("roommates", "bedroom", "needed"),
    [(0, "own", 1), (2, "own", 3), (1, "shared", 1), (2, "shared", 2), (3, "shared", 2)],
)
def test_bedrooms_for_the_group(roommates, bedroom, needed):
    assert bedrooms_needed(prefs(roommates=roommates, bedroom=bedroom)) == needed


def test_a_group_gets_big_enough_homes_and_rooms_at_full_price():
    data = search(roommates=2, max_monthly_budget_cents=150_000)
    assert ids(data["matches"]) == ["demo-01", "demo-21"]
    room, whole = data["matches"]
    assert room["budget"]["split_between"] == 1
    assert whole["budget"]["known_recurring_cost_cents"] == 137_000  # ($4,050 + $60) / 3
    assert whole["explanation"].startswith("Your share of rent and required fees")
    assert data["excluded"]["bedrooms"] == 3


def test_no_roommates_changes_nothing():
    alone, default = search(roommates=0), search()
    for key in ("matches", "provisional", "excluded"):
        assert alone[key] == default[key]


@pytest.mark.parametrize(
    ("address", "area", "inside"),
    [
        ("Fort Greene, Brooklyn, NY", "brooklyn", True),
        ("12 Brooklyn Ave, Boston, MA 02115", "Brooklyn", False),
        ("277 Gold St, Apt 4C, New York, NY 11201", "Manhattan", True),
        ("5 Main St, Jersey City, NJ", "Jersey City", True),
        ("5 Main St, Yorktown, NY", "York", False),
    ],
)
def test_area_matches_the_place_not_the_street(address, area, inside):
    assert in_area(home("a", address_or_area=address), area) is inside


def test_area_leaves_out_other_places():
    data = search(area="Brooklyn")
    shown = data["matches"] + data["provisional"]
    assert shown and all("Brooklyn" in r["listing"]["address_or_area"] for r in shown)
    assert data["excluded"]["area"] == 2
