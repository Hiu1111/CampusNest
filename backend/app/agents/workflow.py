"""The LangGraph workflow that runs the agents.

    Campus -> Housing -> Transportation + Budget, together -> Recommendation

Every agent runs through `_run_agent`, which times it, limits it, retries it where that is
safe, and reports what really happened. A failed agent leaves its part of the state empty,
and the ones after it work with what is there.
"""

import logging
import operator
import os
import time
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as WaitTimeout
from dataclasses import dataclass, field
from datetime import UTC, datetime
from functools import lru_cache
from typing import Annotated, Any, Literal, TypedDict
from uuid import uuid4

# LangGraph comes with a tracer that would send searches to LangSmith if the computer has
# it switched on. Set before the import below, so a search never leaves this server that way.
for _name in ("LANGSMITH_TRACING", "LANGSMITH_TRACING_V2", "LANGCHAIN_TRACING_V2"):
    os.environ[_name] = "false"

from langgraph.config import get_stream_writer  # noqa: E402
from langgraph.graph import END, START, StateGraph  # noqa: E402
from langgraph.runtime import Runtime  # noqa: E402

from app.agents import agents  # noqa: E402
from app.agents.contracts import (  # noqa: E402
    BudgetInput,
    BudgetOutput,
    CampusInput,
    CampusOutput,
    HousingInput,
    HousingOutput,
    RecommendationInput,
    RecommendationOutput,
    TransportationInput,
    TransportationOutput,
)
from app.models.schemas import (  # noqa: E402
    AgentName,
    AgentRun,
    Campus,
    ModelUsage,
    SearchPreferences,
    SearchRequest,
    SearchResponse,
    SourceError,
)
from app.repositories.campuses import CampusProvider  # noqa: E402
from app.services.ai_notes import NoteWriter  # noqa: E402
from app.services.providers.base import ListingProvider  # noqa: E402

logger = logging.getLogger("campusnest.agents")

AGENTS: tuple[AgentName, ...] = (
    "campus",
    "housing",
    "transportation",
    "budget",
    "recommendation",
)


@dataclass(frozen=True)
class Limits:
    seconds: float
    attempts: int


# Housing and Transportation are tried once here: their client already retries inside the
# request limits, and trying again would spend more of them.
DEFAULT_LIMITS: dict[AgentName, Limits] = {
    "campus": Limits(2, 2),
    "housing": Limits(10, 1),
    "transportation": Limits(9, 1),
    "budget": Limits(5, 2),
    # Includes at most one AI request, which gives up first.
    "recommendation": Limits(20, 2),
}


@dataclass(frozen=True)
class Services:
    """What the agents may use. Passed beside the state, so it is never logged or returned."""

    campuses: CampusProvider
    listings: ListingProvider
    writer: NoteWriter | None = None
    limits: dict[AgentName, Limits] = field(default_factory=lambda: DEFAULT_LIMITS)


class SearchState(TypedDict, total=False):
    """Shared by all agents. Each writes only its own key; `runs` is appended to."""

    search_id: str
    searched_at: datetime
    request: SearchRequest
    campus: CampusOutput | None
    housing: HousingOutput | None
    transportation: TransportationOutput | None
    budget: BudgetOutput | None
    recommendation: RecommendationOutput | None
    runs: Annotated[list[AgentRun], operator.add]


@dataclass
class SearchOutcome:
    search_id: str
    runs: list[AgentRun]
    status: Literal["ok", "campus_ambiguous", "campus_not_found", "failed"]
    response: SearchResponse | None = None
    campus_choices: list[Campus] = field(default_factory=list)


@dataclass
class _Report:
    """How to describe a finished agent to the user."""

    summary: str
    counts: dict[str, int] = field(default_factory=dict)
    # Set when the agent finished but something it depends on failed.
    error_code: str | None = None
    model_usage: ModelUsage | None = None


# Bounded, and only for waiting with a time limit: Python can't stop a running thread, so a
# late one is left to finish on its own. The services' own timeouts end it soon after.
_pool = ThreadPoolExecutor(max_workers=32, thread_name_prefix="agent")


def _run_agent[T](
    name: AgentName,
    state: SearchState,
    services: Services,
    work: Callable[[], T],
    describe: Callable[[T], _Report],
    failed: str,
) -> dict[str, Any]:
    limits = services.limits[name]
    emit = get_stream_writer()
    started, clock = datetime.now(UTC), time.perf_counter()
    base = AgentRun(
        search_id=state["search_id"],
        agent=name,
        status="running",
        started_at=started,
        summary=WORKING[name],
    )
    emit(base)
    output: T | None = None
    report = _Report(failed, error_code="internal")
    attempts = 0
    deadline = clock + limits.seconds
    while output is None and attempts < limits.attempts:
        attempts += 1
        future = _pool.submit(work)
        try:
            output = future.result(timeout=max(0.0, deadline - time.perf_counter()))
            report = describe(output)
        except WaitTimeout:
            future.cancel()  # so one still waiting to start never spends a request
            report = _Report(failed, error_code="timeout")
            break
        except Exception:
            output = None
            logger.exception("%s agent failed, search %s", name, state["search_id"])
    run = base.model_copy(
        update={
            "status": "failed"
            if output is None
            else "partial"
            if report.error_code
            else "completed",
            "finished_at": datetime.now(UTC),
            "duration_ms": round((time.perf_counter() - clock) * 1000, 2),
            "attempts": attempts,
            "summary": report.summary,
            "counts": report.counts,
            "error_code": report.error_code,
            "model_usage": report.model_usage,
        }
    )
    _log(run)
    emit(run)
    return {name: output, "runs": [run]}


def _log(run: AgentRun) -> None:
    """One JSON line per agent. No preferences, addresses or listing text."""
    logger.info(run.model_dump_json(exclude={"summary"}, exclude_none=True))


WORKING: dict[AgentName, str] = {
    "campus": "Finding the campus",
    "housing": "Collecting and checking listings",
    "transportation": "Estimating commutes",
    "budget": "Adding up known costs",
    "recommendation": "Filtering and ranking homes",
}


def _count(n: int, one: str, many: str) -> str:
    return f"{n:,} {one if n == 1 else many}"


def _campus(state: SearchState, runtime: Runtime[Services]) -> dict[str, Any]:
    request, services = state["request"], runtime.context

    def describe(out: CampusOutput) -> _Report:
        if out.campus:
            return _Report(f"Found {out.campus.university_name}, {out.campus.campus_name}")
        if out.candidates:
            return _Report(
                f"{len(out.candidates)} campuses match. Choose one",
                {"candidates": len(out.candidates)},
                "ambiguous",
            )
        return _Report("No campus matches", {"candidates": 0}, "not_found")

    return _run_agent(
        "campus",
        state,
        services,
        lambda: agents.campus_agent(
            CampusInput(campus_id=request.campus_id, query=request.campus_query),
            services.campuses,
        ),
        describe,
        "Couldn’t look up the campus",
    )


def _resolved(state: SearchState) -> tuple[Campus, SearchPreferences]:
    found = state["campus"]
    assert found is not None and found.campus is not None  # the graph checks this first
    return found.campus, state["request"].for_campus(found.campus.id)


def _housing(state: SearchState, runtime: Runtime[Services]) -> dict[str, Any]:
    campus, _ = _resolved(state)
    services = runtime.context

    def describe(out: HousingOutput) -> _Report:
        summary = f"Found {_count(len(out.candidates), 'home', 'homes')} near campus"
        if out.duplicates_removed:
            summary += f", {_count(out.duplicates_removed, 'duplicate', 'duplicates')} removed"
        counts = {
            "received": out.received,
            "candidates": len(out.candidates),
            "duplicates_removed": out.duplicates_removed,
            "rejected": out.rejected,
        }
        code = out.errors[0].code if out.errors else "wrong_source" if out.rejected else None
        if out.errors:
            summary = f"{summary}, with a problem" if out.candidates else "Couldn’t get listings"
        return _Report(summary, counts, code)

    return _run_agent(
        "housing",
        state,
        services,
        lambda: agents.housing_agent(HousingInput(campus=campus), services.listings),
        describe,
        "Couldn’t get listings",
    )


def _transportation(state: SearchState, runtime: Runtime[Services]) -> dict[str, Any]:
    services = runtime.context
    task = _transportation_task(state)

    def describe(out: TransportationOutput) -> _Report:
        known = sum(c.estimated_minutes is not None for c in out.commutes.values())
        total = len(out.commutes)
        return _Report(
            f"Commute times for {known:,} of {_count(total, 'home', 'homes')}"
            if total
            else "No homes left that need a commute time",
            {"considered": total, "known": known},
            out.errors[0].code if out.errors else None,
        )

    return _run_agent(
        "transportation",
        state,
        services,
        lambda: agents.transportation_agent(task, services.listings),
        describe,
        "Couldn’t estimate commutes",
    )


def _transportation_task(state: SearchState) -> TransportationInput:
    campus, preferences = _resolved(state)
    housing = state["housing"]
    return TransportationInput(
        campus=campus,
        preferences=preferences,
        candidates=housing.candidates if housing else [],
    )


def _budget(state: SearchState, runtime: Runtime[Services]) -> dict[str, Any]:
    housing = state["housing"]
    task = BudgetInput(
        basis=state["request"].budget_basis,
        people=state["request"].roommates + 1,
        candidates=housing.candidates if housing else [],
    )

    def describe(out: BudgetOutput) -> _Report:
        partial = sum(b.status == "partial" for b in out.budgets.values())
        summary = f"Added up costs for {_count(len(out.budgets), 'home', 'homes')}"
        if partial:
            summary += f", {partial:,} with costs missing"
        return _Report(summary, {"priced": len(out.budgets), "missing_costs": partial})

    return _run_agent(
        "budget",
        state,
        runtime.context,
        lambda: agents.budget_agent(task),
        describe,
        "Couldn’t add up costs",
    )


def _recommendation(state: SearchState, runtime: Runtime[Services]) -> dict[str, Any]:
    services = runtime.context
    campus, preferences = _resolved(state)
    housing = state["housing"] or HousingOutput(
        source_kind=services.listings.source_kind,
        candidates=[],
        received=0,
        rejected=0,
        duplicates_removed=0,
        errors=[_our_error("We couldn’t get listings.")],
        notes=[],
        fetched_at=None,
    )
    budget = state.get("budget")
    if budget is None and housing.candidates:
        # Without costs no budget limit can be checked, so no home may be recommended.
        housing = housing.model_copy(
            update={
                "candidates": [],
                "errors": [*housing.errors, _our_error("We couldn’t check costs.")],
            }
        )
    travel = state.get("transportation")
    if travel is None:
        travel = (
            agents.commutes_unavailable(
                _transportation_task(state),
                next(r.error_code or "" for r in state["runs"] if r.agent == "transportation"),
            )
            if housing.candidates
            else TransportationOutput(commutes={}, errors=[])
        )
    task = RecommendationInput(
        search_id=state["search_id"],
        searched_at=state["searched_at"],
        campus=campus,
        preferences=preferences,
        housing=housing,
        transportation=travel,
        budget=budget or BudgetOutput(budgets={}),
    )

    def describe(out: RecommendationOutput) -> _Report:
        response = out.response
        counts = {
            "matches": len(response.matches),
            "provisional": len(response.provisional),
            "incomplete": len(response.incomplete),
            "excluded": sum(response.excluded.values()),
        }
        ranked = counts["matches"] + counts["provisional"]
        summary = (
            f"Ranked {_count(ranked, 'home', 'homes')}"
            if ranked
            else "No homes to rank"
        )
        if counts["incomplete"]:
            summary += f", {counts['incomplete']:,} can’t be scored"
        if counts["excluded"]:
            summary += f", ruled out {counts['excluded']:,}"
        if out.ai_notes:
            counts["ai_notes"] = out.ai_notes
            summary += f", AI notes on {out.ai_notes}"
        elif out.ai_error:
            summary += ". AI notes weren’t available"
        return _Report(summary, counts, out.ai_error, out.model_usage)

    return _run_agent(
        "recommendation",
        state,
        services,
        lambda: agents.recommendation_agent(task, services.writer),
        describe,
        "Couldn’t rank the homes",
    )


def _our_error(message: str) -> SourceError:
    return SourceError(provider="campusnest", code="internal", message=message)


def _after_campus(state: SearchState) -> str:
    """Stops here until the user has chosen a campus, before anything is spent."""
    found = state["campus"]
    return "housing_agent" if found and found.campus else END


def _after_housing(state: SearchState) -> list[str]:
    housing = state["housing"]
    if housing and housing.candidates:
        return ["transportation_agent", "budget_agent"]
    return ["recommendation_agent"]


@lru_cache
def build_graph() -> Any:
    graph = StateGraph(SearchState, context_schema=Services)
    graph.add_node("campus_agent", _campus)
    graph.add_node("housing_agent", _housing)
    graph.add_node("transportation_agent", _transportation)
    graph.add_node("budget_agent", _budget)
    graph.add_node("recommendation_agent", _recommendation)
    graph.add_edge(START, "campus_agent")
    graph.add_conditional_edges("campus_agent", _after_campus, ["housing_agent", END])
    graph.add_conditional_edges(
        "housing_agent",
        _after_housing,
        ["transportation_agent", "budget_agent", "recommendation_agent"],
    )
    # Waits for both.
    graph.add_edge(["transportation_agent", "budget_agent"], "recommendation_agent")
    graph.add_edge("recommendation_agent", END)
    return graph.compile()


def search_events(
    request: SearchRequest, services: Services
) -> Iterator[AgentRun | SearchOutcome]:
    """Runs a search. Yields each agent as it starts and finishes, then the outcome."""
    search_id = str(uuid4())
    state: SearchState = {
        "search_id": search_id,
        "searched_at": datetime.now(UTC),
        "request": request,
        "runs": [],
    }
    try:
        for kind, chunk in build_graph().stream(
            state, context=services, stream_mode=["custom", "values"]
        ):
            if kind == "custom":
                yield chunk
            else:
                state = chunk
    except Exception:
        logger.exception("Search workflow failed, search %s", search_id)
    outcome = _outcome(state)
    for run in outcome.runs:
        if run.status == "skipped":
            _log(run)
            yield run
    yield outcome


def run_agent_search(request: SearchRequest, services: Services) -> SearchOutcome:
    *_, outcome = search_events(request, services)
    assert isinstance(outcome, SearchOutcome)
    return outcome


def _outcome(state: SearchState) -> SearchOutcome:
    ran = {r.agent: r for r in state["runs"]}
    runs = [
        ran.get(name)
        or AgentRun(
            search_id=state["search_id"],
            agent=name,
            status="skipped",
            summary="Not needed for this search",
        )
        for name in AGENTS
    ]
    found = state.get("campus")
    outcome = SearchOutcome(state["search_id"], runs, "failed")
    done = state.get("recommendation")
    if done:
        outcome.status = "ok"
        outcome.response = done.response.model_copy(update={"agent_runs": runs})
    elif found and not found.campus:
        outcome.status = "campus_ambiguous" if found.candidates else "campus_not_found"
        outcome.campus_choices = found.candidates
    return outcome
