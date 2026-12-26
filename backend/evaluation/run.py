"""Measures the agent workflow against the plain pipeline it was built from.

    cd backend && .venv/bin/python -m evaluation.run

Uses demo data and simulated services only. Writes docs/evaluation.md and
evaluation/results.json.
"""

import os

# Before anything reads .env, which may be live.
os.environ.update(
    LISTING_MODE="demo", RENTCAST_API_KEY="", ROUTING_PROVIDER="none", LLM_PROVIDER="none"
)

import json
import logging
import platform
import statistics
import sys
import tempfile
import time
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from unittest.mock import patch

import httpx

from app.agents import agents
from app.agents.workflow import (
    DEFAULT_LIMITS,
    Limits,
    SearchOutcome,
    Services,
    run_agent_search,
    search_events,
)
from app.models.schemas import SearchPreferences, SearchRequest, SearchResponse
from app.services import search as pipeline
from app.services.providers.base import ListingProvider
from app.services.providers.demo import DemoProvider
from evaluation.checker import explanation_problems
from evaluation.mocks import CAMPUSES, World, seconds_to_campus
from evaluation.phrases import HELD_OUT, PHRASES, misses

HERE = Path(__file__).resolve().parent
SCENARIOS: list[dict[str, Any]] = json.loads((HERE / "scenarios.json").read_text())
GROUPS = ("matches", "provisional", "incomplete")


def groups(response: dict[str, Any]) -> dict[str, list[str]]:
    return {g: sorted(r["listing"]["id"] for r in response[g]) for g in GROUPS}


def comparable(response: dict[str, Any]) -> dict[str, Any]:
    """Everything that should be the same whichever way a search ran."""
    changing = {"search_id", "searched_at", "agent_runs"}
    return {k: v for k, v in response.items() if k not in changing}


def baseline(search: dict[str, Any], provider: ListingProvider) -> SearchResponse:
    campus = CAMPUSES.get(search["campus_id"])
    assert campus is not None
    return pipeline.run_search(campus, SearchPreferences(**search), provider)


def workflow(
    search: dict[str, Any], provider: ListingProvider, routing_seconds: float | None = None
) -> SearchOutcome:
    limits = dict(DEFAULT_LIMITS)
    if routing_seconds:
        limits["transportation"] = Limits(routing_seconds, 1)
    return run_agent_search(SearchRequest(**search), Services(CAMPUSES, provider, None, limits))


def accuracy() -> dict[str, Any]:
    searches = [s for s in SCENARIOS if "status" not in s["expect"]]
    tally = {
        "searches": len(searches),
        "campus_checks": len(SCENARIOS) - len(searches),
        "campus_checks_correct": 0,
        "baseline_correct": 0,
        "workflow_correct": 0,
        "identical": 0,
        "homes": 0,
        "explanations_valid": {"baseline": 0, "workflow": 0},
    }
    for case in SCENARIOS:
        ours = workflow(case["search"], DemoProvider())
        if "status" in case["expect"]:
            ids = [c.id for c in ours.campus_choices]
            tally["campus_checks_correct"] += (
                ours.status == case["expect"]["status"] and ids == case["expect"]["campuses"]
            )
            continue
        assert ours.response is not None
        found = ours.response.model_dump(mode="json")
        plain_search = {k: v for k, v in case["search"].items() if k != "campus_query"}
        plain_search["campus_id"] = found["campus"]["id"]
        plain = baseline(plain_search, DemoProvider()).model_dump(mode="json")
        tally["workflow_correct"] += groups(found) == case["expect"]
        tally["baseline_correct"] += groups(plain) == case["expect"]
        tally["identical"] += comparable(found) == comparable(plain)
        for name, data in (("workflow", found), ("baseline", plain)):
            for result in (r for g in GROUPS for r in data[g]):
                tally["homes"] += name == "workflow"
                tally["explanations_valid"][name] += not explanation_problems(
                    result, data["filters"]
                )
    return tally


BIG_SEARCHES: list[dict[str, Any]] = [
    {
        "campus_id": "nyu-tandon",
        "max_monthly_budget_cents": budget * 100,
        "max_commute_minutes": minutes,
        "travel_mode": mode,
        "min_bedrooms": bedrooms,
    }
    for budget in (1800, 2600, 4000)
    for minutes in (15, 45)
    for mode in ("walking", "transit", "driving")
    for bedrooms in (None, 2)
]


def rule_breaks(response: dict[str, Any], world: World) -> int:
    """Homes shown that break a limit, plus homes wrongly left out, worked out from raw rows."""
    want = response["filters"]
    raw = {r["id"]: r for r in world.rows}
    allowed = {
        key
        for key, r in raw.items()
        if r["price"] * 100 <= want["max_monthly_budget_cents"]
        and r["bedrooms"] >= (want["min_bedrooms"] or 0)
    }
    shown = {r["listing"]["external_id"]: r for g in GROUPS for r in response[g]}
    wrong = len(shown.keys() - allowed)
    for key, result in shown.items():
        minutes = result["commute"]["estimated_minutes"]
        if minutes is not None and key in raw:
            row = raw[key]
            true = -(
                -seconds_to_campus(
                    round(row["latitude"], 5), round(row["longitude"], 5), world.campus
                )
                // 60
            )
            wrong += minutes != true or minutes > want["max_commute_minutes"]
    missing = len(allowed - shown.keys()) - response["excluded"].get("over_commute", 0)
    return wrong + abs(missing)


def big_accuracy(folder: Path) -> dict[str, int]:
    world = World(folder)
    out = {"searches": len(BIG_SEARCHES), "homes": len(world.rows), "shown": 0}
    out |= {"baseline_breaks": 0, "workflow_breaks": 0, "identical": 0}
    for search in BIG_SEARCHES:
        plain = baseline(search, world.provider).model_dump(mode="json")
        ours = workflow(search, world.provider).response
        assert ours is not None
        found = ours.model_dump(mode="json")
        out["shown"] += sum(len(found[g]) for g in GROUPS)
        out["baseline_breaks"] += rule_breaks(plain, world)
        out["workflow_breaks"] += rule_breaks(found, world)
        out["identical"] += comparable(plain) == comparable(found)
    out["listing_requests"], out["routing_requests"] = world.listing_calls, world.routing_calls
    return out


def _ms(work: Callable[[], object]) -> float:
    began = time.perf_counter()
    work()
    return (time.perf_counter() - began) * 1000


def _spread(times: list[float]) -> dict[str, float]:
    ordered = sorted(times)
    return {
        "median": round(statistics.median(ordered), 2),
        "p95": round(ordered[max(0, -(-len(ordered) * 95 // 100) - 1)], 2),
    }


def first_progress(search: dict[str, Any], provider: ListingProvider) -> float:
    began = time.perf_counter()
    events = search_events(SearchRequest(**search), Services(CAMPUSES, provider))
    next(events)
    first = (time.perf_counter() - began) * 1000
    for _ in events:
        pass
    return first


def speed(folder: Path) -> list[dict[str, Any]]:
    demo = {"campus_id": "nyu-tandon"}
    wide = {**demo, "max_monthly_budget_cents": 400_000, "max_commute_minutes": 60}
    world = World(folder)
    baseline(wide, world.provider)  # saves the listings and routes
    rows = []

    def compare(name: str, runs: int, prepare: Callable[[str], None], search: Any, get: Any) -> None:
        plain, ours, first, cost = [], [], [], []
        for n in range(runs):
            # Alternate which goes first, so warm-up favors neither.
            for way in ("plain", "ours") if n % 2 else ("ours", "plain"):
                prepare(f"{len(rows)}-{n}-{way}")
                if way == "plain":
                    plain.append(_ms(lambda: baseline(search, get())))
                else:
                    ours.append(_ms(lambda: cost.append(workflow(search, get()))))
        prepare(f"{len(rows)}-first")
        first = [first_progress(search, get()) for _ in range(3)]
        budgets = [r.duration_ms for o in cost for r in o.runs if r.agent == "budget"]
        rows.append(
            {
                "condition": name,
                "runs": runs,
                "baseline_ms": _spread(plain),
                "workflow_ms": _spread(ours),
                "added_ms": round(statistics.median(ours) - statistics.median(plain), 2),
                "budget_agent_ms": round(statistics.median(budgets), 2),
                "first_progress_ms": round(statistics.median(first), 2),
            }
        )

    demo_provider = DemoProvider()
    compare("Demo, 8 homes", 200, lambda _: None, demo, lambda: demo_provider)
    compare("500 homes, all saved", 60, lambda _: None, wide, lambda: world.provider)
    slow = World(folder)
    slow.listing_delay, slow.routing_delay = 0.2, 0.5
    compare(
        "500 homes, nothing saved, simulated 200 ms listing and 500 ms routing",
        12,
        slow.restart,
        wide,
        lambda: slow.provider,
    )
    return rows


def failures(folder: Path) -> list[dict[str, str]]:
    search = {"campus_id": "nyu-tandon", "max_monthly_budget_cents": 400_000}
    search["max_commute_minutes"] = 60
    rows = []

    def verdict(response: SearchResponse | None) -> str:
        if response is None:
            return "Clear error"
        shown = [r for g in GROUPS for r in getattr(response, g)]
        if any(
            r.budget.known_recurring_cost_cents > search["max_monthly_budget_cents"]
            for r in shown
        ):
            return "WRONG RESULT"
        if response.coverage == "unknown":
            return "Clear error"
        ranked = len(response.matches) + len(response.provisional)
        if response.errors:
            return f"Usable: {len(shown)} homes listed, {ranked} scored, problem reported"
        return f"Full result, {ranked} scored"

    def crash(*_: Any) -> Any:
        raise RuntimeError("simulated")

    def once(real: Any) -> Any:
        calls: list[int] = []

        def flaky(*args: Any) -> Any:
            calls.append(1)
            if len(calls) == 1:
                raise RuntimeError("simulated")
            return real(*args)

        return flaky

    def check(name: str, setup: Callable[[World], list[Any]], cap: float | None = None) -> None:
        answers = []
        for way in ("baseline", "workflow"):
            world = World(folder)
            world.restart(f"fail-{len(rows)}-{way}")
            patches = setup(world)
            for p in patches:
                p.start()
            began = time.perf_counter()
            try:
                answer = verdict(
                    baseline(search, world.provider)
                    if way == "baseline"
                    else workflow(search, world.provider, cap).response
                )
            except Exception as error:
                answer = f"Crash ({type(error).__name__})"
            finally:
                for p in patches:
                    p.stop()
            if cap:
                answer += f", after {time.perf_counter() - began:.1f} s"
            answers.append(answer)
        rows.append({"failure": name, "baseline": answers[0], "workflow": answers[1]})

    def reply(attribute: str, value: Any) -> Callable[[World], list[Any]]:
        def setup(world: World) -> list[Any]:
            setattr(world, attribute, value)
            return []

        return setup

    check("Listing service answers with an error", reply("listing_reply", httpx.Response(500)))
    check("Listing service unreachable", reply("listing_reply", httpx.ConnectError("x")))
    check(
        "Unexpected error in the listing code",
        lambda w: [patch.object(w.provider, "listings_for_campus", crash)],
    )
    check("Travel time service answers with an error", reply("routing_reply", httpx.Response(500)))
    check(
        "Travel time service sends nonsense",
        reply("routing_reply", httpx.Response(200, json={"no": 1})),
    )
    check(
        "Unexpected error in the travel time code",
        lambda w: [patch.object(w.provider, "get_commutes", crash)],
    )
    check(
        "Travel times take 2 s, with the agent’s limit set to 0.5 s",
        reply("routing_delay", 2.0),
        cap=0.5,
    )
    check(
        "Cost calculation fails once",
        lambda w: [
            patch.object(pipeline, "calculate_budget", once(pipeline.calculate_budget)),
            patch.object(agents, "budget_agent", once(agents.budget_agent)),
        ],
    )
    check(
        "Cost calculation always fails",
        lambda w: [
            patch.object(pipeline, "calculate_budget", crash),
            patch.object(agents, "budget_agent", crash),
        ],
    )
    return rows


def conversation() -> dict[str, int]:
    return {
        "phrases": len(PHRASES),
        "phrases_correct": len(PHRASES) - len(misses(PHRASES)),
        "held_out": len(HELD_OUT),
        "held_out_correct": len(HELD_OUT) - len(misses(HELD_OUT)),
    }


def report(data: dict[str, Any]) -> str:
    a, b, c = data["accuracy"], data["large"], data["conversation"]
    speed_rows = "\n".join(
        f"| {r['condition']} | {r['runs']} | {r['baseline_ms']['median']} / "
        f"{r['baseline_ms']['p95']} | {r['workflow_ms']['median']} / {r['workflow_ms']['p95']} | "
        f"{r['added_ms']} | {r['budget_agent_ms']} | {r['first_progress_ms']} |"
        for r in data["speed"]
    )
    failure_rows = "\n".join(
        f"| {r['failure']} | {r['baseline']} | {r['workflow']} |" for r in data["failures"]
    )
    return f"""# Agent workflow evaluation

Measured {data["measured_at"][:10]} on {data["machine"]}, Python {data["python"]}. Written by
`backend/evaluation/run.py`; don't edit by hand. To repeat it, from `backend`:

```bash
.venv/bin/python -m evaluation.run
```

It compares the LangGraph workflow with the plain pipeline (`run_search`) it was built from.
It uses demo homes and simulated services, so no live request is made. AI is off. These numbers
say nothing about real listings, real commute times or how a deployed server performs.

## Accuracy

The right answers come from `evaluation/checker.py`, which reads the raw data and shares no
filter or cost code with the app.

| Check | Plain pipeline | Agent workflow |
|---|---|---|
| {a["searches"]} demo searches: every home in the right group | {a["baseline_correct"]}/{a["searches"]} | {a["workflow_correct"]}/{a["searches"]} |
| {a["campus_checks"]} campus questions: one ambiguous, one unknown | Not supported | {a["campus_checks_correct"]}/{a["campus_checks"]} |
| {b["searches"]} searches over {b["homes"]} simulated homes: homes wrongly shown or left out | {b["baseline_breaks"]} | {b["workflow_breaks"]} |
| Explanations with only correct figures, gaps admitted | {a["explanations_valid"]["baseline"]}/{a["homes"]} | {a["explanations_valid"]["workflow"]}/{a["homes"]} |

Both gave identical results and order in {a["identical"]}/{a["searches"]} demo and
{b["identical"]}/{b["searches"]} simulated searches. The agents call the same services, so the
workflow is not more accurate, and wasn't meant to be.

The {2 * b["searches"]} simulated searches, both ways, used {b["listing_requests"]} listing request and {b["routing_requests"]} travel time requests in
all. The rest came from saved results.

## Conversation

{c["phrases"]} phrases a student might type, each checked for the campus, settings and next step the assistant
should give: **{c["phrases_correct"]} read correctly now**. A second set of {c["held_out"]}, written after the rules and first tried
without changes, scored **21 of 32**. That first try is the better guess for new wording. The rules were then
improved with it, and it scores {c["held_out_correct"]} of {c["held_out"]} now. One person wrote every phrase, so real students will do worse.

## Time

Milliseconds, median / 95th percentile.

| Condition | Runs each | Plain pipeline | Agent workflow | Added | Budget Agent alone | First progress shown |
|---|---|---|---|---|---|---|
{speed_rows}

The workflow is **not faster**. It adds a few milliseconds for coordination. Running Budget beside
Transportation saves at most the Budget Agent's own time, because adding up costs is quick. What the
user gains is seeing progress early instead of waiting for everything.

## Failures

| What goes wrong | Plain pipeline | Agent workflow |
|---|---|---|
{failure_rows}

## Not measured

- **AI wording and AI reading of described searches.** No AI key was available. Tests use a scripted
  stand-in to check that bad answers are rejected, but the quality, speed and cost of real answers
  are unknown.
- Many people searching at once.
"""


def main() -> None:
    logging.disable(logging.CRITICAL)  # failures below are on purpose
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        parts = {name: root / name for name in ("large", "speed", "failures")}
        for path in parts.values():
            path.mkdir()
        data = {
            "measured_at": datetime.now(UTC).isoformat(timespec="seconds"),
            "machine": f"{platform.system()} {platform.machine()}",
            "python": platform.python_version(),
            "accuracy": accuracy(),
            "conversation": conversation(),
            "large": big_accuracy(parts["large"]),
            "speed": speed(parts["speed"]),
            "failures": failures(parts["failures"]),
        }
    (HERE / "results.json").write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    text = report(data)
    (HERE.parents[1] / "docs" / "evaluation.md").write_text(text)
    sys.stdout.write(text)


if __name__ == "__main__":
    main()
