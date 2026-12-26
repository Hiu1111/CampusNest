"""The five agents. Each is a rule-based specialist over an existing service.

None of them asks an AI model for a fact, a filter or a ranking. The Recommendation Agent
may ask one to word a few notes, after everything is decided.
"""

from app.agents.contracts import (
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
from app.models.schemas import Commute, Listing, SourceError
from app.repositories.campuses import CampusProvider
from app.services.ai_notes import NoteWriter
from app.services.dedup import deduplicate
from app.services.providers.base import ListingProvider, ProviderResult
from app.services.routing import CommuteResult, unknown_commute
from app.services.search import build_response, calculate_budget, shortlist


def campus_agent(task: CampusInput, campuses: CampusProvider) -> CampusOutput:
    """Finds the exact campus. Never guesses between several."""
    if task.campus_id is not None:
        return CampusOutput(campus=campuses.get(task.campus_id), candidates=[])
    found = campuses.find(task.query or "")
    if len(found) == 1:
        return CampusOutput(campus=found[0], candidates=found)
    return CampusOutput(campus=None, candidates=found)


def housing_agent(task: HousingInput, provider: ListingProvider) -> HousingOutput:
    """Fetches listings from the active source, checks them and removes duplicates."""
    found = provider.listings_for_campus(task.campus)
    # Demo and real homes must never mix, whatever a provider returns.
    genuine = [x for x in found.listings if x.source_kind == provider.source_kind]
    candidates = deduplicate(genuine)
    return HousingOutput(
        source_kind=provider.source_kind,
        candidates=candidates,
        received=len(found.listings),
        rejected=len(found.listings) - len(genuine),
        duplicates_removed=len(genuine) - len(candidates),
        errors=found.errors,
        notes=found.notes,
        fetched_at=found.fetched_at,
    )


def transportation_agent(
    task: TransportationInput, provider: ListingProvider
) -> TransportationOutput:
    """Estimates commutes for homes still in the running, and checks what comes back.

    It runs beside the Budget Agent, so it works out the known cost itself to choose which
    homes are worth one of the few lookups. Same function, so the two can't disagree.
    """
    budgets = {
        x.id: calculate_budget(
            x, task.preferences.budget_basis, task.preferences.roommates + 1
        )
        for x in task.candidates
    }
    homes = shortlist(task.candidates, budgets, task.campus, task.preferences)
    if not homes:
        return TransportationOutput(commutes={}, errors=[])
    travel = provider.get_commutes(homes, task.campus, task.preferences.travel_mode)
    commutes: dict[str, Commute] = {}
    errors = list(travel.errors)
    wrong = 0
    for home in homes:
        commute = travel.commutes.get(home.id)
        if (
            commute is None
            or commute.listing_id != home.id
            or commute.campus_id != task.campus.id
            or commute.mode != task.preferences.travel_mode
        ):
            wrong += 1
            commute = _unknown(home, task)
        commutes[home.id] = commute
    if wrong:
        errors.append(
            SourceError(
                provider="campusnest",
                code="bad_response",
                message=f"We left out {wrong} travel times that didn’t match the search.",
            )
        )
    return TransportationOutput(commutes=commutes, errors=errors)


def _unknown(home: Listing, task: TransportationInput) -> Commute:
    return unknown_commute(home, task.campus, task.preferences.travel_mode, "service_error")


def commutes_unavailable(task: TransportationInput, code: str) -> TransportationOutput:
    """Stands in for a failed Transportation Agent: homes stay listed, commutes unknown."""
    return TransportationOutput(
        commutes={x.id: _unknown(x, task) for x in task.candidates},
        errors=[
            SourceError(
                provider="campusnest",
                code="timeout" if code == "timeout" else "internal",
                message="We couldn’t estimate travel times.",
            )
        ],
    )


def budget_agent(task: BudgetInput) -> BudgetOutput:
    """Adds up known monthly costs and lists the ones nobody told us."""
    return BudgetOutput(
        budgets={x.id: calculate_budget(x, task.basis, task.people) for x in task.candidates}
    )


def recommendation_agent(
    task: RecommendationInput, writer: NoteWriter | None
) -> RecommendationOutput:
    """Applies the filters, ranks, and explains using only what the other agents returned."""
    housing = task.housing
    response = build_response(
        search_id=task.search_id,
        source_kind=housing.source_kind,
        campus=task.campus,
        prefs=task.preferences,
        found=ProviderResult(
            # Only the count is used here: received rows less the ones we rejected.
            listings=housing.candidates,
            errors=housing.errors,
            notes=housing.notes,
            fetched_at=housing.fetched_at,
        ),
        candidates=housing.candidates,
        budgets=task.budget.budgets,
        travel=CommuteResult(task.transportation.commutes, task.transportation.errors),
        now=task.searched_at,
    ).model_copy(update={"duplicates_removed": housing.duplicates_removed})
    if writer is None:
        return RecommendationOutput(response=response)
    notes = writer.write(response)
    for result in [*response.matches, *response.provisional]:
        result.ai_note = notes.by_listing.get(result.listing.id)
    return RecommendationOutput(
        response=response,
        ai_notes=len(notes.by_listing),
        ai_error=notes.error,
        model_usage=notes.usage,
    )
