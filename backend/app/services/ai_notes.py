"""Optional AI wording for the top homes, checked figure by figure before anyone sees it.

The model gets numbers and fixed labels only. Titles, addresses and every other text from a
listing are left out, so a listing can't slip instructions into the request.
"""

import json
import re
import threading
from collections import OrderedDict
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Any

from pydantic import BaseModel

from app.models.schemas import ModelUsage, SearchPreferences, SearchResponse, SearchResult
from app.services.ai import AiClient, AiUnavailable, get_ai

MAX_HOMES = 5
MAX_NOTE_LENGTH = 240
MAX_SAVED = 200

INSTRUCTIONS = """\
You write one short note for each rental home a student is considering. The app has already \
filtered, scored and ranked the homes. Your note helps the student see the trade-off between \
cost and commute.

For each home, write one or two plain sentences, at most 200 characters.
- Use only the figures given for that home. Write money as $1,250 and time as 14 min. Do not \
calculate new figures.
- When a cost is listed as unknown, say it is unknown.
- Do not compare homes or use words like best, cheapest or closest.
- Do not describe the area, safety, the building or anything else you were not given.
- Return each home's id exactly as given."""


class _Note(BaseModel):
    id: str
    text: str


class _Notes(BaseModel):
    notes: list[_Note]


@dataclass
class NotesResult:
    by_listing: dict[str, str] = field(default_factory=dict)
    usage: ModelUsage | None = None
    error: str | None = None


def _dollars(cents: int) -> str:
    return f"${cents / 100:,.0f}" if cents % 100 == 0 else f"${cents / 100:,.2f}"


def home_facts(home_id: str, result: SearchResult, prefs: SearchPreferences) -> dict[str, Any]:
    budget, minutes = result.budget, result.commute.estimated_minutes
    left = prefs.max_monthly_budget_cents - budget.known_recurring_cost_cents
    walks = result.commute.walk_only
    return {
        "id": home_id,
        "known_monthly_cost": _dollars(budget.known_recurring_cost_cents),
        "left_in_budget": _dollars(left),
        "commute": f"{minutes} min",
        "travel": "walking" if walks else result.commute.mode,
        # So a share is never worded as the price of the home.
        "cost_is_for": "one person's share" if budget.split_between > 1 else "the listed rent",
        "housing_type": result.listing.housing_type.replace("_", " "),
        "unknown_costs": [x.replace("_", " ") for x in budget.unknown_recurring_items],
    }


# A claim nothing we send could support.
UNSUPPORTED = re.compile(
    r"https?:|www\.|[<>\[\]{}@]|\b(best|cheap\w*|lowest|closest|nearest|shortest|safe\w*|quiet|"
    r"guarantee\w*|verified|confirmed|free|included?|includes|no (extra |other )?(fees|costs)|"
    r"all[- ]in|total cost|everything|neighbou?rhood|crime|ignore|instructions?|contact|"
    r"call|email|apply|deposit|wire)\b",
    re.IGNORECASE,
)
NUMBER_WORDS = re.compile(
    r"\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|twenty|thirty|"
    r"forty|fifty|sixty|seventy|eighty|ninety|hundreds?|thousands?|half|double|twice|"
    r"quarter|third)\b",
    re.IGNORECASE,
)


def note_is_grounded(text: str, facts: dict[str, Any], prefs: SearchPreferences) -> bool:
    """Whether every figure in a note is one of this home's own, with the right unit."""
    if not text.strip() or len(text) > MAX_NOTE_LENGTH:
        return False
    if UNSUPPORTED.search(text) or NUMBER_WORDS.search(text):
        return False
    money = {
        facts["known_monthly_cost"],
        facts["left_in_budget"],
        _dollars(prefs.max_monthly_budget_cents),
    }
    minutes = {facts["commute"], f"{prefs.max_commute_minutes} min"}
    rest = text
    for found in re.findall(r"\$\s?\d+(?:,\d{3})*(?:\.\d+)?", text):
        if found.replace(" ", "") not in money:
            return False
        rest = rest.replace(found, " ", 1)
    for found in re.findall(r"\d+[ -]?min(?:utes?|s)?\b", rest):
        if f"{re.match(r'\d+', found).group()} min" not in minutes:  # type: ignore[union-attr]
            return False
        rest = rest.replace(found, " ", 1)
    if re.search(r"\d", rest):
        return False
    # Leaving out a missing cost would make a home sound cheaper than we know it is.
    return not facts["unknown_costs"] or bool(
        re.search(r"unknown|not known|don.t know|not stated|unclear", text, re.IGNORECASE)
    )


class NoteWriter:
    def __init__(self, ai: AiClient) -> None:
        self.ai = ai
        self._saved: OrderedDict[str, dict[str, str]] = OrderedDict()
        self._lock = threading.Lock()

    def write(self, response: SearchResponse) -> NotesResult:
        """Notes for the top homes. Never raises, and never changes the response."""
        homes = [*response.matches, *response.provisional][:MAX_HOMES]
        if not homes:
            return NotesResult()
        prefs = response.filters
        facts = [home_facts(f"home-{i}", r, prefs) for i, r in enumerate(homes, 1)]
        question = json.dumps(
            {
                "budget": _dollars(prefs.max_monthly_budget_cents),
                "longest_commute": f"{prefs.max_commute_minutes} min",
                "homes": facts,
            }
        )
        with self._lock:
            saved = self._saved.get(question)
        usage = None
        if saved is None:
            try:
                answer, usage = self.ai.ask(INSTRUCTIONS, question, _Notes)
            except AiUnavailable as problem:
                return NotesResult(error=problem.code)
            saved = {}
            by_id = {f["id"]: f for f in facts}
            for note in answer.notes:
                known = by_id.pop(note.id, None)  # unknown and repeated IDs are dropped
                if known and note_is_grounded(note.text, known, prefs):
                    saved[note.id] = note.text.strip()
            with self._lock:
                self._saved[question] = saved
                while len(self._saved) > MAX_SAVED:
                    self._saved.popitem(last=False)
        notes = {
            r.listing.id: saved[f["id"]] for r, f in zip(homes, facts, strict=True)
            if f["id"] in saved
        }
        return NotesResult(notes, usage, None if notes else "bad_response")


@lru_cache
def _writer(ai: AiClient) -> NoteWriter:
    return NoteWriter(ai)


def get_note_writer() -> NoteWriter | None:
    ai = get_ai()
    return _writer(ai) if ai else None
