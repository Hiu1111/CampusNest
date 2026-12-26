import itertools

import pytest

from app.models.schemas import SearchPreferences, SearchResult
from app.repositories.campuses import CatalogCampusProvider
from app.services.scoring import WEIGHTS, lookup_order, rank, score
from tests.test_api import ids, search
from tests.test_dedup import home


def prefs(**extra):
    return SearchPreferences(campus_id="nyu-tandon", max_monthly_budget_cents=200_000, **extra)


@pytest.mark.parametrize(
    ("cost", "minutes", "expected"),
    [
        (200_000, 30, 0.0),  # exactly at both limits
        (0, 0, 100.0),
        (100_000, 15, 50.0),
        (150_000, 12, 42.5),  # 0.25 x 50% + 0.6 x 50%
        (300_000, 60, 0.0),  # never negative
    ],
)
def test_score_arithmetic(cost, minutes, expected):
    assert score(cost, minutes, prefs())[0] == expected


def test_priority_changes_the_weights():
    results = {p: score(100_000, 30, prefs(priority=p))[0] for p in WEIGHTS}
    assert results == {"balanced": 25.0, "cost": 35.0, "commute": 15.0}
    assert all(sum(w) == 1 for w in WEIGHTS.values())


def test_displayed_breakdown_adds_up_to_the_score():
    for result in search()["matches"]:
        b = result["score_breakdown"]
        total = 100 * (
            b["affordability"] * b["affordability_weight"] + b["commute"] * b["commute_weight"]
        )
        assert result["score"] == pytest.approx(total, abs=0.06)


def test_matches_are_ranked_and_repeatable():
    data = search(max_monthly_budget_cents=300_000, max_commute_minutes=60)
    scores = [r["score"] for r in data["matches"]]
    assert scores == sorted(scores, reverse=True)
    again = search(max_monthly_budget_cents=300_000, max_commute_minutes=60)
    assert ids(again["matches"]) == ids(data["matches"])


def test_ties_break_on_listing_id():
    base = search()["matches"][0]
    twins = [
        SearchResult.model_validate(
            {**base, "score": 40.0, "listing": {**base["listing"], "id": name}}
        )
        for name in ("c", "a", "b")
    ]
    for order in itertools.permutations(twins):
        for r in order:
            r.highlights.clear()
        assert [r.listing.id for r in rank(list(order))] == ["a", "b", "c"]


def test_highlights_name_what_each_home_is_best_at():
    found = {r["listing"]["id"]: r["highlights"] for r in search()["matches"]}
    assert found == {
        "demo-01": ["best_match", "lowest_cost"],
        "demo-02": ["shortest_commute"],
        "demo-08": [],
    }


def test_a_lone_match_is_not_called_best():
    data = search(max_monthly_budget_cents=145_000)
    assert [r["highlights"] for r in data["matches"]] == [[]]


def test_cheap_home_with_long_commute_is_excluded():
    # demo-05 costs only $1,180 but takes 32 minutes.
    data = search(max_commute_minutes=31)
    assert "demo-05" not in ids(data["matches"] + data["provisional"] + data["incomplete"])
    assert data["excluded"]["over_commute"] == 1
    assert "demo-05" in ids(search(max_commute_minutes=35)["matches"])


def test_unknown_commute_is_never_scored():
    for campus in ("nyu-tandon", "northeastern-boston", "uconn-storrs"):
        for result in search(campus_id=campus)["incomplete"]:
            assert result["score"] is None
            assert result["score_breakdown"] is None
            assert result["highlights"] == []


def test_budget_can_include_utilities():
    # demo-01 is $1,450 rent + $0 fees + $95 utilities.
    def matches(basis, dollars):
        data = search(budget_basis=basis, max_monthly_budget_cents=dollars * 100)
        return ids(data["matches"])

    assert "demo-01" in matches("rent_and_fees", 1450)
    assert "demo-01" not in matches("with_utilities", 1544)
    assert "demo-01" in matches("with_utilities", 1545)


def test_unknown_utilities_matter_only_when_the_budget_covers_them():
    assert "demo-02" in ids(search()["matches"])
    data = search(budget_basis="with_utilities")
    result = next(r for r in data["provisional"] if r["listing"]["id"] == "demo-02")
    assert "utilities_unknown" in result["reason_codes"]
    assert "under your budget" not in result["explanation"]


def test_one_time_costs_stay_out_of_monthly_figures():
    result = next(r for r in search()["matches"] if r["listing"]["id"] == "demo-02")
    budget = result["budget"]
    assert budget["one_time_costs_cents"] == 50_000
    assert budget["known_recurring_cost_cents"] == 176_500
    assert budget["total_known_monthly_cents"] == 176_500
    assert budget["unknown_recurring_items"] == ["utilities"]


def test_unknown_fees_give_a_provisional_score_never_a_match():
    data = search()
    (result,) = data["provisional"]  # demo-07: fees and utilities unknown
    assert result["match_status"] == "provisional"
    assert "fees_unknown" in result["reason_codes"]
    assert result["budget"]["unknown_recurring_items"] == ["mandatory_fees", "utilities"]
    assert result["highlights"] == []
    cost = result["budget"]["known_recurring_cost_cents"]
    assert cost == result["listing"]["monthly_rent_cents"]
    preferences = SearchPreferences(campus_id="nyu-tandon")
    assert result["score"] == score(cost, result["commute"]["estimated_minutes"], preferences)[0]
    assert "mandatory monthly fees" in result["explanation"]


def test_rent_only_budget_ignores_fees_but_never_hides_them():
    # demo-06 is $1,750 rent + $75 fees.
    limits = {"max_monthly_budget_cents": 175_000, "housing_type": "studio"}
    assert "demo-06" not in ids(search(**limits)["matches"])
    data = search(budget_basis="rent_only", **limits)
    result = next(r for r in data["matches"] if r["listing"]["id"] == "demo-06")
    assert result["budget"]["known_recurring_cost_cents"] == 175_000
    assert result["budget"]["total_known_monthly_cents"] >= 182_500
    assert result["explanation"].startswith("Rent uses exactly your full budget")


def test_rent_only_budget_does_not_turn_unknown_fees_into_a_match():
    data = search(budget_basis="rent_only")
    assert "demo-07" in ids(data["provisional"])
    assert "demo-07" not in ids(data["matches"])


def test_lookups_go_first_to_homes_that_are_cheap_and_near():
    campus = CatalogCampusProvider().get("nyu-tandon")

    def key(id, rent, lat, **extra):
        home_ = home(id, latitude=lat, longitude=-73.98675, rent_cents=rent, **extra)
        return lookup_order(home_, rent, campus, prefs(travel_mode="walking"))

    order = sorted(
        [
            key("dear and near", 190_000, 40.695),
            key("cheap and near", 100_000, 40.695),
            key("cheap, too far to walk", 50_000, 40.80),
            key("rent unclear", 50_000, 40.695, rent_scope="unknown"),
            lookup_order(home("no coordinates"), 50_000, campus, prefs()),
        ]
    )
    assert [k[2] for k in order[:2]] == ["cheap and near", "dear and near"]
    assert all(k[0] for k in order[2:])
