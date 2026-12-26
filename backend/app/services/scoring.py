"""The match score. Plain arithmetic on known facts, so equal inputs give equal ranks.

Uses only cost, commute and the user's own limits and priority. Never add anything about
who lives in an area.
"""

from app.models.schemas import (
    Campus,
    Listing,
    Priority,
    ScoreBreakdown,
    SearchPreferences,
    SearchResult,
    TravelMode,
)
from app.repositories.listings import miles_between

# (affordability, commute)
WEIGHTS: dict[Priority, tuple[float, float]] = {
    "balanced": (0.5, 0.5),
    "cost": (0.7, 0.3),
    "commute": (0.3, 0.7),
}

# About the fastest each mode covers ground, door to door. Only for choosing what to look up.
REACH_MPH: dict[TravelMode, float] = {"walking": 4, "transit": 25, "driving": 60}


def lookup_order(
    listing: Listing, cost_cents: int, campus: Campus, prefs: SearchPreferences
) -> tuple[bool, float, str]:
    """Sort key putting the homes most worth a commute lookup first.

    Same weights as the score, with straight-line distance standing in for the commute we
    don't have yet. That distance is never shown and never becomes a commute or a score.
    """
    if listing.latitude is None or listing.longitude is None:
        return (True, 0, listing.id)
    reach = REACH_MPH[prefs.travel_mode] * prefs.max_commute_minutes / 60
    nearness = 1 - miles_between(campus, listing) / reach
    cost_weight, commute_weight = WEIGHTS[prefs.priority]
    promise = cost_weight * (1 - cost_cents / prefs.max_monthly_budget_cents)
    promise += commute_weight * max(0.0, nearness)
    # Last: homes too far to make it in time, and ones we couldn't score anyway.
    return (nearness < 0 or listing.rent_scope == "unknown", -promise, listing.id)


def score(cost_cents: int, minutes: int, prefs: SearchPreferences) -> tuple[float, ScoreBreakdown]:
    """0 is right at both limits; 100 would be a free home on campus.

    `cost_cents` is what is known. When fees or utilities are missing from it the result must
    be shown as provisional, because the real cost can only be higher and the score lower.
    """
    affordability = max(0.0, 1 - cost_cents / prefs.max_monthly_budget_cents)
    commute = max(0.0, 1 - minutes / prefs.max_commute_minutes)
    cost_weight, commute_weight = WEIGHTS[prefs.priority]
    total = 100 * (affordability * cost_weight + commute * commute_weight)
    return round(total, 1), ScoreBreakdown(
        affordability=round(affordability, 4),
        commute=round(commute, 4),
        affordability_weight=cost_weight,
        commute_weight=commute_weight,
    )


def rank(matches: list[SearchResult]) -> list[SearchResult]:
    """Highest displayed score first; ties go by listing ID. Marks what each one is best at."""
    ordered = sorted(matches, key=lambda r: (-(r.score or 0), r.listing.id))
    if len(ordered) < 2:
        return ordered  # "best" means nothing with nothing to compare against
    ordered[0].highlights.append("best_match")
    cheapest = min(r.budget.known_recurring_cost_cents for r in ordered)
    closest = min(r.commute.estimated_minutes or 0 for r in ordered)
    for result in ordered:
        if result.budget.known_recurring_cost_cents == cheapest:
            result.highlights.append("lowest_cost")
        if result.commute.estimated_minutes == closest:
            result.highlights.append("shortest_commute")
    return ordered
