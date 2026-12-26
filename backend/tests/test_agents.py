"""The agent workflow: that it runs what it says, survives failures and changes no result."""

import json
import logging
import threading
import time

import httpx
import pytest
from fastapi.testclient import TestClient
from langsmith.utils import tracing_is_enabled

from app.agents import agents
from app.agents.workflow import (
    AGENTS,
    DEFAULT_LIMITS,
    Limits,
    SearchOutcome,
    Services,
    run_agent_search,
    search_events,
)
from app.main import app
from app.models.schemas import SearchPreferences, SearchRequest
from app.services.providers.demo import DemoProvider
from app.services.search import run_search
from evaluation.checker import expected_demo, explanation_problems
from evaluation.mocks import CAMPUSES, World
from evaluation.run import SCENARIOS, comparable, groups

client = TestClient(app)


def run(provider, writer=None, limits=None, **search):
    request = SearchRequest(**{"campus_id": "nyu-tandon", **search})
    return run_agent_search(
        request, Services(CAMPUSES, provider, writer, {**DEFAULT_LIMITS, **(limits or {})})
    )


def statuses(outcome):
    return {r.agent: r.status for r in outcome.runs}


@pytest.fixture
def world(tmp_path):
    return World(tmp_path, count=60)


WIDE = {"max_monthly_budget_cents": 500_000, "max_commute_minutes": 60}


@pytest.mark.parametrize("case", SCENARIOS, ids=lambda c: c["name"])
def test_scenarios_have_the_expected_outcome(case):
    outcome = run(DemoProvider(), **{"campus_id": None, **case["search"]})
    if "status" in case["expect"]:
        assert outcome.status == case["expect"]["status"]
        assert [c.id for c in outcome.campus_choices] == case["expect"]["campuses"]
        assert statuses(outcome)["housing"] == "skipped"  # nothing is spent before the choice
        return
    data = outcome.response.model_dump(mode="json")
    assert groups(data) == case["expect"]
    # The saved answers still agree with the separate checker.
    campus_id = data["campus"]["id"]
    assert expected_demo({**case["search"], "campus_id": campus_id}) == case["expect"]
    for result in data["matches"] + data["provisional"] + data["incomplete"]:
        assert explanation_problems(result, data["filters"]) == []
    prefs = SearchPreferences(**data["filters"])
    baseline = run_search(CAMPUSES.get(campus_id), prefs, DemoProvider())
    assert comparable(data) == comparable(baseline.model_dump(mode="json"))


def test_every_agent_runs_once_in_order_and_two_run_together(world):
    world.routing_delay = 0.15
    outcome = run(world.provider, **WIDE)
    runs = {r.agent: r for r in outcome.runs}
    assert tuple(runs) == AGENTS
    assert set(statuses(outcome).values()) == {"completed"}
    assert {r.search_id for r in outcome.runs} == {outcome.response.search_id}
    assert runs["campus"].finished_at <= runs["housing"].started_at
    assert runs["housing"].finished_at <= runs["transportation"].started_at
    # The budget is done while commutes are still being looked up.
    assert runs["budget"].started_at < runs["transportation"].finished_at
    assert runs["budget"].finished_at < runs["transportation"].finished_at
    assert runs["transportation"].finished_at <= runs["recommendation"].started_at
    assert runs["transportation"].duration_ms >= 150
    assert runs["housing"].counts["received"] == 60


def test_progress_arrives_while_agents_work(world):
    world.routing_delay = 0.3
    began = time.perf_counter()
    seen = []
    services = Services(CAMPUSES, world.provider)
    for event in search_events(SearchRequest(campus_id="nyu-tandon", **WIDE), services):
        name = "end" if isinstance(event, SearchOutcome) else (event.agent, event.status)
        seen.append((name, time.perf_counter() - began))
    at = dict(seen)
    assert at[("transportation", "running")] < 0.25 < at[("transportation", "completed")]
    assert at[("budget", "completed")] < 0.25
    assert seen[-1][0] == "end"


def test_workflow_matches_the_baseline_and_shares_its_cache(world):
    prefs = SearchPreferences(campus_id="nyu-tandon", **WIDE)
    baseline = run_search(world.campus, prefs, world.provider)
    assert (world.listing_calls, world.routing_calls) == (1, 1)
    outcome = run(world.provider, **WIDE)
    assert (world.listing_calls, world.routing_calls) == (1, 1)  # all from saved copies
    ours, theirs = (x.model_dump(mode="json") for x in (outcome.response, baseline))
    assert comparable(ours) == comparable(theirs)
    assert ours["provisional"]


def test_nothing_is_looked_up_when_no_home_fits(world):
    outcome = run(world.provider, max_monthly_budget_cents=10_000)
    assert world.routing_calls == 0
    assert outcome.response.excluded == {"over_budget": 60}


# One agent fails at a time


def test_listing_source_down_is_an_error_not_an_empty_result(world):
    world.listing_reply = httpx.Response(500)
    outcome = run(world.provider)
    assert outcome.response.coverage == "unknown"
    assert outcome.response.errors
    assert statuses(outcome) == {
        "campus": "completed",
        "housing": "partial",
        "transportation": "skipped",
        "budget": "skipped",
        "recommendation": "completed",
    }
    assert world.listing_calls == 1


def test_a_crashing_source_is_tried_once(monkeypatch, world):
    calls = []

    def crash(campus):
        calls.append(campus)
        raise RuntimeError("secret detail")

    monkeypatch.setattr(world.provider, "listings_for_campus", crash)
    outcome = run(world.provider)
    assert statuses(outcome)["housing"] == "failed"
    assert outcome.response.coverage == "unknown"
    assert len(calls) == 1  # another try could spend another request
    assert "secret detail" not in outcome.response.model_dump_json()


@pytest.mark.parametrize("how", ["error", "crash", "slow"])
def test_homes_stay_listed_when_commutes_fail(monkeypatch, world, how):
    release = threading.Event()
    limits = {}
    if how == "error":
        world.routing_reply = httpx.Response(500)
    elif how == "crash":
        monkeypatch.setattr(world.provider, "get_commutes", lambda *a: 1 / 0)
    else:
        monkeypatch.setattr(world.provider, "get_commutes", lambda *a: release.wait(5))
        limits = {"transportation": Limits(0.1, 1)}
    outcome = run(world.provider, limits=limits, **WIDE)
    release.set()
    response = outcome.response
    assert response.incomplete and not response.matches and not response.provisional
    assert all(r.score is None for r in response.incomplete)
    assert {r.commute.unavailable_reason for r in response.incomplete} <= {
        "service_error",
        "over_limit",
    }
    assert response.errors
    transport = next(r for r in outcome.runs if r.agent == "transportation")
    expected = {"error": ("partial",), "crash": ("failed",), "slow": ("failed",)}[how]
    assert transport.status in expected
    if how == "slow":
        assert transport.error_code == "timeout"
    # A budget limit still holds when commutes are missing.
    assert all(r.budget.known_recurring_cost_cents <= 500_000 for r in response.incomplete)


def test_a_commute_for_the_wrong_trip_is_not_used(monkeypatch, world):
    real = world.provider.get_commutes

    def wrong(listings, campus, mode):
        result = real(listings, campus, mode)
        first = listings[0].id
        result.commutes[first] = result.commutes[first].model_copy(update={"mode": "driving"})
        del result.commutes[listings[1].id]
        return result

    monkeypatch.setattr(world.provider, "get_commutes", wrong)
    outcome = run(world.provider, **WIDE)
    assert statuses(outcome)["transportation"] == "partial"
    assert "2 travel times" in outcome.response.errors[0].message


def test_a_one_off_budget_failure_is_retried(monkeypatch, world):
    real, calls = agents.budget_agent, []

    def flaky(task):
        calls.append(1)
        if len(calls) == 1:
            raise RuntimeError
        return real(task)

    monkeypatch.setattr(agents, "budget_agent", flaky)
    outcome = run(world.provider, **WIDE)
    budget = next(r for r in outcome.runs if r.agent == "budget")
    assert (budget.status, budget.attempts) == ("completed", 2)
    assert outcome.response.provisional


def test_no_home_is_recommended_when_costs_cannot_be_checked(monkeypatch, world):
    monkeypatch.setattr(agents, "budget_agent", lambda task: 1 / 0)
    outcome = run(world.provider, **WIDE)
    assert statuses(outcome)["budget"] == "failed"
    assert outcome.response.coverage == "unknown"
    assert groups(outcome.response.model_dump(mode="json")) == {
        "matches": [],
        "provisional": [],
        "incomplete": [],
    }


def test_a_failed_recommendation_is_a_clear_error(monkeypatch):
    monkeypatch.setattr(agents, "recommendation_agent", lambda *a: 1 / 0)
    response = client.post("/api/search", json={"campus_id": "nyu-tandon"})
    assert response.status_code == 500
    assert response.json() == {"detail": "We couldn’t finish this search."}
    lines = stream({"campus_id": "nyu-tandon"})
    assert lines[-1]["type"] == "error"
    assert lines[-2]["run"]["status"] == "failed"


def test_homes_from_another_source_are_dropped(monkeypatch, world):
    real = world.provider.listings_for_campus

    def mixed(campus):
        result = real(campus)
        result.listings.extend(DemoProvider().listings_for_campus(campus).listings)
        return result

    monkeypatch.setattr(world.provider, "listings_for_campus", mixed)
    outcome = run(world.provider, **WIDE)
    housing = next(r for r in outcome.runs if r.agent == "housing")
    assert (housing.status, housing.error_code) == ("partial", "wrong_source")
    assert "demo-" not in json.dumps(groups(outcome.response.model_dump(mode="json")))


# The API


def stream(body):
    response = client.post("/api/search/stream", json=body)
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "application/x-ndjson"
    return [json.loads(line) for line in response.text.splitlines()]


def test_stream_ends_with_the_same_result_as_the_plain_search():
    lines = stream({"campus_id": "nyu-tandon"})
    assert [x["type"] for x in lines] == ["agent"] * 10 + ["result"]
    plain = client.post("/api/search", json={"campus_id": "nyu-tandon"}).json()
    assert comparable(lines[-1]["data"]) == comparable(plain)
    finished = [x["run"] for x in lines[:-1] if x["run"]["status"] != "running"]
    assert len(finished) == 5
    assert {json.dumps(r) for r in finished} == {
        json.dumps(r) for r in lines[-1]["data"]["agent_runs"]
    }


def test_an_ambiguous_campus_stops_and_asks():
    lines = stream({"campus_query": "NYU"})
    assert lines[-1]["type"] == "choose_campus"
    assert [c["id"] for c in lines[-1]["candidates"]] == ["nyu-tandon", "nyu-washington-square"]
    plain = client.post("/api/search", json={"campus_query": "NYU"})
    assert plain.status_code == 409
    assert len(plain.json()["detail"]["candidates"]) == 2
    assert client.post("/api/search", json={"campus_query": "Hogwarts"}).status_code == 404


@pytest.mark.parametrize("body", [{}, {"campus_id": "nyu-tandon", "campus_query": "NYU"}])
def test_exactly_one_way_to_name_the_campus(body):
    assert client.post("/api/search", json=body).status_code == 422
    assert client.post("/api/search/stream", json=body).status_code == 422


def test_logs_have_timings_but_no_preferences_or_addresses(caplog):
    with caplog.at_level(logging.INFO, logger="campusnest.agents"):
        run(DemoProvider(), max_monthly_budget_cents=123_400)
    lines = [json.loads(r.message) for r in caplog.records if r.name == "campusnest.agents"]
    assert [x["agent"] for x in lines if x["agent"] not in ("transportation", "budget")] == [
        "campus",
        "housing",
        "recommendation",
    ]
    assert len(lines) == 5
    assert all(x["duration_ms"] >= 0 and x["search_id"] for x in lines)
    assert "123400" not in caplog.text and "Brooklyn" not in caplog.text


def test_searches_are_never_sent_to_a_tracing_service():
    assert not tracing_is_enabled()
