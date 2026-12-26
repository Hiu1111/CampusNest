"""Scores the assistant on phrases a student might type. Run: python -m evaluation.phrases"""

import json
import sys
from datetime import date
from pathlib import Path
from typing import Any

from app.models.schemas import AssistantReply, AssistantRequest, StatedSettings
from app.repositories.campuses import CatalogCampusProvider
from app.services.assistant import respond

HERE = Path(__file__).parent
PHRASES = json.loads((HERE / "phrases.json").read_text())
HELD_OUT = json.loads((HERE / "phrases_held_out.json").read_text())
TODAY = date(2026, 12, 26)
CAMPUSES = CatalogCampusProvider()
NAMES = {
    "campus_id": "campus_id",
    "roommates": "roommates",
    "bedroom": "bedroom",
    "area": "area",
    "commute": "max_commute_minutes",
    "mode": "travel_mode",
    "type": "housing_type",
    "bedrooms": "min_bedrooms",
    "basis": "budget_basis",
    "priority": "priority",
}
ASKED_ORDER = ["campus", "budget", "roommates", "commute", "mode", "confirm"]


def request_for(text: str, given: str) -> AssistantRequest:
    full: dict[str, Any] = {
        "campus_id": "nyu-tandon",
        "max_monthly_budget_cents": 150_000,
        "roommates": 2,
        "bedroom": "own",
        "max_commute_minutes": 30,
        "travel_mode": "transit",
    }
    if given.startswith("results"):
        if "+area" in given:
            full["area"] = "Brooklyn"
        if "+studio" in given:
            full["housing_type"] = "studio"
        return AssistantRequest(text=text, settings=StatedSettings(**full), searched=True)
    if not given:
        return AssistantRequest(text=text)
    asked: Any = given.removeprefix("ask:")
    known = ["campus_id", "max_monthly_budget_cents", "roommates", "max_commute_minutes"]
    known = [*known, "travel_mode"][: ASKED_ORDER.index(asked)]
    return AssistantRequest(
        text=text, asked=asked, settings=StatedSettings(**{k: full[k] for k in known})
    )


def wrong(expect: dict[str, Any], reply: AssistantReply) -> dict[str, Any]:
    """Every expected value the reply missed, with what it said instead."""
    s = reply.settings
    got: dict[str, Any] = {k: getattr(s, field) for k, field in NAMES.items()}
    got["budget"] = s.max_monthly_budget_cents and s.max_monthly_budget_cents / 100
    got["move_in"] = s.move_in_date and s.move_in_date.isoformat()
    got["campuses"] = len(reply.campus_choices) or int(reply.campus is not None)
    got |= {"ask": reply.ask, "action": reply.action, "sort": reply.sort, "compare": reply.compare}
    return {k: got[k] for k, value in expect.items() if got[k] != value}


def misses(phrases: list[dict[str, Any]] = PHRASES) -> list[tuple[str, str, dict[str, Any], dict[str, Any]]]:
    found = []
    for p in phrases:
        reply = respond(request_for(p["text"], p["given"]), CAMPUSES, None, TODAY)
        if bad := wrong(p["expect"], reply):
            found.append((p["text"], p["given"], p["expect"], bad))
    return found


if __name__ == "__main__":
    phrases = PHRASES + HELD_OUT
    failed = misses(phrases)
    for text, given, expect, bad in failed:
        print(f"- {text!r} [{given}]\n  wanted {expect}\n  got    {bad}")
    print(f"{len(phrases) - len(failed)} of {len(phrases)} read correctly")
    sys.exit(bool(failed))
