"""Works out the right answer separately from the app, from the raw data.

Deliberately shares no filter, cost or ranking code with app/. If both had the same mistake
it would have been made twice.
"""

import json
import re
from pathlib import Path
from typing import Any

DEMO = Path(__file__).resolve().parents[1] / "app" / "fixtures" / "demo_listings.json"

DEFAULTS = {
    "max_monthly_budget_cents": 180_000,
    "max_commute_minutes": 30,
    "travel_mode": "transit",
    "housing_type": "any",
    "move_in_date": None,
    "min_bedrooms": None,
    "budget_basis": "rent_and_fees",
    "roommates": 0,
    "bedroom": "own",
    "area": None,
}


def expected_demo(search: dict[str, Any]) -> dict[str, list[str]]:
    """Which demo homes belong in each group."""
    want = {**DEFAULTS, **search}
    groups: dict[str, list[str]] = {"matches": [], "provisional": [], "incomplete": []}
    seen = set()
    for row in json.loads(DEMO.read_text())["listings"]:
        times = row["demo_commutes"].get(want["campus_id"])
        if times is None or row["external_id"] in seen:
            continue
        seen.add(row["external_id"])
        minutes = times.get(want["travel_mode"])
        fees, utilities = row["mandatory_monthly_fees_cents"], row["utilities_cents"]
        cost = row["rent_cents"]
        if want["budget_basis"] != "rent_only":
            cost += fees or 0
        if want["budget_basis"] == "with_utilities":
            cost += utilities or 0
        people, whole = want["roommates"] + 1, row["rent_scope"] == "whole_unit"
        sleeps = max(1, row["bedrooms"]) * (1 if want["bedroom"] == "own" else 2)
        if whole:
            cost /= people
        starts, needed = row["available_from"], want["move_in_date"]
        if (
            want["housing_type"] not in ("any", row["housing_type"])
            or (want["min_bedrooms"] or 0) > row["bedrooms"]
            or (whole and people > 1 and sleeps < people)
            or (want["area"] or "").lower() not in row["address_or_area"].lower()
            or cost > want["max_monthly_budget_cents"]
            or (needed and starts and starts > needed)
            or (minutes is not None and minutes > want["max_commute_minutes"])
        ):
            continue
        missing = (
            fees is None
            or (want["budget_basis"] == "with_utilities" and utilities is None)
            or (needed and starts is None)
        )
        group = "incomplete" if minutes is None else "provisional" if missing else "matches"
        groups[group].append(row["id"])
    return {k: sorted(v) for k, v in groups.items()}


def explanation_problems(result: dict[str, Any], filters: dict[str, Any]) -> list[str]:
    """Figures in an explanation that aren't this home's, and gaps it doesn't admit."""
    text, problems = result["explanation"], []
    cost = result["budget"]["known_recurring_cost_cents"]
    left = filters["max_monthly_budget_cents"] - cost
    for amount in re.findall(r"\$([\d,]+(?:\.\d\d)?)", text):
        if round(float(amount.replace(",", "")) * 100) != left:
            problems.append(f"${amount} is not what is left")
    minutes = {result["commute"]["estimated_minutes"], filters["max_commute_minutes"]}
    for found in re.findall(r"(\d+) min", text):
        if int(found) not in minutes:
            problems.append(f"{found} min is not this home’s")
    admits = "don’t know" in text
    unknown = any(code.endswith("_unknown") for code in result["reason_codes"])
    if admits != unknown:
        problems.append("missing information isn’t admitted")
    if result["match_status"] == "match" and unknown:
        problems.append("called a match with something unknown")
    return problems
