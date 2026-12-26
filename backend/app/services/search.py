"""Deterministic search: fetch, deduplicate, filter, explain."""

from collections import Counter
from datetime import UTC, datetime, timedelta
from typing import Literal
from uuid import uuid4

from app.models.schemas import (
    BudgetBasis,
    BudgetBreakdown,
    Campus,
    Commute,
    ExclusionReason,
    Listing,
    ReasonCode,
    SearchPreferences,
    SearchResponse,
    SearchResult,
    SourceKind,
)
from app.services.dedup import deduplicate
from app.services.providers.base import ListingProvider, ProviderResult
from app.services.routing import CommuteResult
from app.services.scoring import lookup_order, rank, score

STALE_AFTER_DAYS = 14

COUNTED: dict[BudgetBasis, str] = {
    "rent_only": "rent",
    "rent_and_fees": "rent and required fees",
    "with_utilities": "rent, required fees and utilities",
}
MODE_PHRASE = {"walking": "on foot", "transit": "by public transit", "driving": "by car"}


def is_stale(listing: Listing, now: datetime) -> bool:
    # The demo fixture isn't a real source, so its age means nothing.
    return (
        listing.source_kind != "demo"
        and now - listing.source_checked_at > timedelta(days=STALE_AFTER_DAYS)
    )


def calculate_budget(listing: Listing, basis: BudgetBasis) -> BudgetBreakdown:
    fees, utilities = listing.mandatory_monthly_fees_cents, listing.utilities_cents
    unknown: list[Literal["mandatory_fees", "utilities"]] = []
    if fees is None:
        unknown.append("mandatory_fees")
    if utilities is None:
        unknown.append("utilities")
    rent = listing.monthly_rent_cents
    total = rent + (fees or 0) + (utilities or 0)
    counted = {
        "rent_only": rent,
        "rent_and_fees": rent + (fees or 0),
        "with_utilities": total,
    }
    return BudgetBreakdown(
        basis=basis,
        known_recurring_cost_cents=counted[basis],
        total_known_monthly_cents=total,
        unknown_recurring_items=unknown,
        one_time_costs_cents=listing.one_time_fees_cents,
        status="partial" if unknown else "complete",
    )


def exclusion_reason(
    listing: Listing, budget: BudgetBreakdown, prefs: SearchPreferences
) -> ExclusionReason | None:
    """The first filter this listing is known to fail, commute aside. Unknowns never fail."""
    if listing.listing_status == "unavailable":
        return "unavailable"
    if prefs.housing_type not in ("any", listing.housing_type):
        return "housing_type"
    if (
        prefs.min_bedrooms is not None
        and listing.bedrooms is not None
        and listing.bedrooms < prefs.min_bedrooms
    ):
        return "bedrooms"
    if budget.known_recurring_cost_cents > prefs.max_monthly_budget_cents:
        return "over_budget"
    if prefs.move_in_date and listing.available_from and (
        listing.available_from > prefs.move_in_date
    ):
        return "available_too_late"
    return None


def _money(cents: int) -> str:
    return f"${cents / 100:,.0f}" if cents % 100 == 0 else f"${cents / 100:,.2f}"


def build_result(
    listing: Listing,
    commute: Commute,
    budget: BudgetBreakdown,
    prefs: SearchPreferences,
    now: datetime,
) -> SearchResult:
    met: list[ReasonCode] = []
    unknown: list[ReasonCode] = []
    fits: list[str] = []
    gaps: list[str] = []

    counted = COUNTED[budget.basis]
    rent_only = budget.basis == "rent_only"
    if listing.mandatory_monthly_fees_cents is None:
        unknown.append("fees_unknown")
        gaps.append("whether there are mandatory monthly fees")
    if budget.basis == "with_utilities" and listing.utilities_cents is None:
        unknown.append("utilities_unknown")
        gaps.append("what utilities cost")
    left = prefs.max_monthly_budget_cents - budget.known_recurring_cost_cents
    if unknown and not rent_only:
        fits.append(
            f"known costs leave {_money(left)} of your budget"
            if left
            else "known costs already use your full budget"
        )
    else:
        met.append("within_budget")
        fits.append(
            f"{counted} {'comes' if rent_only else 'come'} in {_money(left)} under your budget"
            if left
            else f"{counted} {'uses' if rent_only else 'use'} exactly your full budget"
        )

    if commute.estimated_minutes is None:
        unknown.append("commute_unknown")
        gaps.append(f"how long the trip takes {MODE_PHRASE[commute.mode]}")
    else:
        met.append("within_commute")
        fits.append(
            f"the trip is {commute.estimated_minutes} min "
            f"{MODE_PHRASE['walking' if commute.walk_only else commute.mode]}, "
            f"within your {prefs.max_commute_minutes} min limit"
        )

    if prefs.move_in_date:
        if listing.available_from is None:
            unknown.append("availability_unknown")
            gaps.append("when it becomes available")
        else:
            met.append("available_by_move_in")
            fits.append("it is available by your move-in date")

    if prefs.min_bedrooms is not None and listing.bedrooms is None:
        unknown.append("bedrooms_unknown")
        gaps.append("how many bedrooms it has")

    if listing.rent_scope == "unknown":
        unknown.append("rent_scope_unknown")
        gaps.append("whether this rent is for the entire home or one room")

    sentences = []
    if fits:
        sentences.append(_sentence(fits))
    if gaps:
        sentences.append("We don’t know " + _join(gaps) + ".")

    total, breakdown = None, None
    status: Literal["match", "provisional", "incomplete"] = "incomplete"
    if commute.estimated_minutes is not None and listing.rent_scope != "unknown":
        status = "provisional" if unknown else "match"
        total, breakdown = score(
            budget.known_recurring_cost_cents, commute.estimated_minutes, prefs
        )
    return SearchResult(
        listing=listing,
        commute=commute,
        budget=budget,
        score=total,
        score_breakdown=breakdown,
        highlights=[],
        match_status=status,
        reason_codes=met + unknown,
        warnings=["stale_source"] if is_stale(listing, now) else [],
        explanation=" ".join(sentences),
    )


def _join(parts: list[str]) -> str:
    return parts[0] if len(parts) == 1 else f"{', '.join(parts[:-1])} and {parts[-1]}"


def _sentence(parts: list[str]) -> str:
    text = _join(parts)
    return text[0].upper() + text[1:] + "."


def shortlist(
    candidates: list[Listing],
    budgets: dict[str, BudgetBreakdown],
    campus: Campus,
    prefs: SearchPreferences,
) -> list[Listing]:
    """Homes still in the running before commutes are known, most worth a lookup first."""
    remaining = [x for x in candidates if not exclusion_reason(x, budgets[x.id], prefs)]
    return sorted(
        remaining,
        key=lambda x: lookup_order(x, budgets[x.id].known_recurring_cost_cents, campus, prefs),
    )


def settle_commute(commute: Commute, campus: Campus, prefs: SearchPreferences) -> Commute:
    """Turns a long transit trip into "unknown" where local bus schedules are missing."""
    if (
        commute.estimated_minutes is None
        or commute.estimated_minutes <= prefs.max_commute_minutes
        or commute.method != "routing_service"
        or commute.mode != "transit"
        or campus.local_transit_data
    ):
        return commute
    # A bus the service doesn't know about may be quicker, so this rules nothing out.
    return commute.model_copy(
        update={
            "estimated_minutes": None,
            "assumption": None,
            "walk_only": False,
            "status": "unavailable",
            "unavailable_reason": "no_route",
        }
    )


def build_response(
    *,
    search_id: str,
    source_kind: SourceKind,
    campus: Campus,
    prefs: SearchPreferences,
    found: ProviderResult,
    candidates: list[Listing],
    budgets: dict[str, BudgetBreakdown],
    travel: CommuteResult,
    now: datetime,
) -> SearchResponse:
    """Apply every hard filter, score and rank. The only place results are decided."""
    excluded: Counter[ExclusionReason] = Counter()
    results: list[SearchResult] = []
    for listing in candidates:
        budget = budgets[listing.id]
        reason = exclusion_reason(listing, budget, prefs)
        if reason:
            excluded[reason] += 1
            continue
        commute = settle_commute(travel.commutes[listing.id], campus, prefs)
        minutes = commute.estimated_minutes
        if minutes is not None and minutes > prefs.max_commute_minutes:
            excluded["over_commute"] += 1
        else:
            results.append(build_result(listing, commute, budget, prefs, now))

    return SearchResponse(
        search_id=search_id,
        source_mode=source_kind,
        campus=campus,
        filters=prefs,
        coverage="available" if candidates else "unknown" if found.errors else "none",
        errors=found.errors + travel.errors,
        matches=rank([r for r in results if r.match_status == "match"]),
        # Ranked, but nothing is named "best" or "cheapest" on costs that aren't complete.
        provisional=sorted(
            (r for r in results if r.match_status == "provisional"),
            key=lambda r: (-(r.score or 0), r.listing.id),
        ),
        incomplete=sorted(
            (r for r in results if r.match_status == "incomplete"),
            key=lambda r: (r.budget.known_recurring_cost_cents, r.listing.id),
        ),
        notes=found.notes,
        excluded=dict(excluded),
        duplicates_removed=len(found.listings) - len(candidates),
        searched_at=now,
        source_fetched_at=found.fetched_at,
        source_last_updated=max((c.source_checked_at for c in candidates), default=None),
    )


def run_search(
    campus: Campus, prefs: SearchPreferences, provider: ListingProvider
) -> SearchResponse:
    """The whole search as one plain function. The agent workflow runs the same steps; this
    is kept as the baseline it is measured against."""
    now = datetime.now(UTC)
    found = provider.listings_for_campus(campus)
    candidates = deduplicate(found.listings)
    budgets = {x.id: calculate_budget(x, prefs.budget_basis) for x in candidates}
    # Cheap checks first, so routes are only looked up for homes still in the running.
    remaining = shortlist(candidates, budgets, campus, prefs)
    travel = provider.get_commutes(remaining, campus, prefs.travel_mode)
    return build_response(
        search_id=str(uuid4()),
        source_kind=provider.source_kind,
        campus=campus,
        prefs=prefs,
        found=found,
        candidates=candidates,
        budgets=budgets,
        travel=travel,
        now=now,
    )
