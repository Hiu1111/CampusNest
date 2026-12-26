"""The campus catalog: every degree-granting school in the U.S. Never picks between campuses.

Three lists, all kept in the app so a lookup never leaves this server:

- campuses.json: the first seven campuses, each checked by hand
- more_campuses.json: well-known second campuses the federal list folds into the main one
- universities.json: the federal directory (scripts/build_universities.py makes it)
"""

import json
import re
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any, Protocol

from app.models.schemas import Campus

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"
IGNORED_WORDS = {"of", "the", "at", "and"}


def _load(name: str) -> Any:
    return json.loads((FIXTURES / name).read_text())


CHECKED = "2026-12-26"
CHECKED_BY_HAND = frozenset(row["id"] for row in _load("campuses.json"))

# States with no transit feed listed by Transitous on 2026-12-26. Territories have none either.
NO_TRANSIT_FEED = set("AL AK CT ID MS NE ND OK SC SD PR GU VI AS MP FM PW MH".split())


@dataclass(frozen=True)
class _Entry:
    campus: Campus
    # As the source spells it: "University of California-San Diego".
    name: str
    aliases: tuple[str, ...]
    # Student numbers in five bands, 5 the largest. Only for putting likelier answers first.
    size: int
    words: frozenset[str]


def _words(text: str) -> list[str]:
    text = re.sub(r"[.'’]", "", text.lower())
    return re.findall(r"[a-z0-9]+", text)


def _readable(name: str) -> str:
    """"University of California-San Diego" as "University of California, San Diego"."""
    name = re.sub(r"-Main Campus$| Campus Immersion$", "", name)
    # Not the hyphen in "Winston-Salem" or "Urbana-Champaign".
    return re.sub(r"((?:University|College|Institute)\b[^-]*)-(?!Champaign|Salem)", r"\1, ", name, count=1)


def _entry(campus: Campus, aliases: list[str], size: int) -> _Entry:
    named = [campus.university_name, campus.campus_name, campus.city, campus.state, *aliases]
    name = campus.university_name
    shown = campus.model_copy(update={"university_name": _readable(name)})
    return _Entry(shown, name, tuple(aliases), size, frozenset(_words(" ".join(named))))


@lru_cache
def _catalog() -> tuple[_Entry, ...]:
    entries = []
    for row in _load("campuses.json"):
        aliases = row.pop("aliases")
        entries.append(_entry(Campus.model_validate(row), aliases, 5))
    for row in _load("more_campuses.json"):
        aliases = row.pop("aliases")
        campus = Campus(
            **row,
            local_transit_data=None,
            source="CampusNest list; coordinates from OpenStreetMap (ODbL)",
            checked_at=CHECKED,
        )
        entries.append(_entry(campus, aliases, 4))
    for row in _load("universities.json"):
        campus = Campus(
            id=f"ipeds-{row['unitid']}",
            university_name=row["name"],
            # The directory names schools, not campuses, so the town tells them apart.
            campus_name=row["city"],
            address=row["address"],
            city=row["city"],
            state=row["state"],
            latitude=row["lat"],
            longitude=row["lon"],
            timezone=row["timezone"],
            website=row["website"],
            listing_radius_miles=row["radius"],
            local_transit_data=False if row["state"] in NO_TRANSIT_FEED else None,
            source="U.S. Department of Education, IPEDS 2024",
            checked_at=CHECKED,
        )
        entries.append(_entry(campus, row["aliases"], row["size"]))
    return tuple(entries)


@lru_cache
def _by_id() -> dict[str, Campus]:
    return {e.campus.id: e.campus for e in _catalog()}


class CampusProvider(Protocol):
    def find(self, query: str) -> list[Campus]:
        """Every campus the query could mean. The caller must let the user choose."""

    def get(self, campus_id: str) -> Campus | None: ...


class CatalogCampusProvider:
    def find(self, query: str) -> list[Campus]:
        return find_campuses(query)

    def get(self, campus_id: str) -> Campus | None:
        return _by_id().get(campus_id)


def find_campuses(query: str) -> list[Campus]:
    """Campuses where every query word starts some catalog word, likeliest first.

    An empty query lists the seven checked by hand, for browsing.
    """
    if not query.strip():
        return [e.campus for e in _catalog() if e.campus.id in CHECKED_BY_HAND]
    terms = [w for w in _words(query) if w not in IGNORED_WORDS]
    if not terms:
        return []
    asked = " ".join(terms)
    found = []
    for order, entry in enumerate(_catalog()):
        if not all(t in entry.words or any(w.startswith(t) for w in entry.words) for t in terms):
            continue
        names = (entry.name, *entry.aliases)
        exact = any(" ".join(w for w in _words(n) if w not in IGNORED_WORDS) == asked for n in names)
        in_name = set(terms) <= set(_words(" ".join(names)))
        whole = all(t in entry.words for t in terms)
        found.append(((not exact, not in_name, not whole, -entry.size, order), entry.campus))
    return [campus for _, campus in sorted(found, key=lambda pair: pair[0])]


# --- Schools named in a sentence ---------------------------------------------------------------

SHORT_NAMES = {
    "New York University": ["NYU"],
    "Northeastern University": ["Northeastern", "NEU"],
    "University of Connecticut": ["UConn"],
}
CAMPUS_NICKNAMES = {
    "nyu-tandon": ["Tandon", "NYU Tandon", "NYU Tandon School of Engineering", "NYU Poly", "NYU Brooklyn", "NYU engineering"],
    "nyu-washington-square": ["NYU Manhattan", "NYU main campus", "NYU Greenwich Village"],
    "northeastern-boston": ["Northeastern main campus"],
}
WHOLE_SCHOOL = re.compile(r"-(?:Main Campus|Campus Immersion|[A-Z][a-z]+ Campus)$")
STATES = set(
    "alabama alaska arizona arkansas california colorado connecticut delaware florida georgia "
    "hawaii idaho illinois indiana iowa kansas kentucky louisiana maine maryland massachusetts "
    "michigan minnesota mississippi missouri montana nebraska nevada ohio oklahoma oregon "
    "pennsylvania tennessee texas utah vermont virginia washington wisconsin wyoming".split()
) | {
    "new hampshire", "new jersey", "new mexico", "new york", "north carolina", "north dakota",
    "rhode island", "south carolina", "south dakota", "west virginia",
}  # fmt: skip
# Words people use about housing, which are also some school's initials or short name.
NOT_SCHOOLS = set(
    "a i im my me we us it is in on or and the to of for at by no not yes ok any all only just "
    "show find search compare best top cheap cheaper cheapest close closer closest near more "
    "less max min studio room rooms home homes house apartment apartments place places bus "
    "train subway car walk walking drive driving budget rent can have want need looking go "
    "start new main campus college university school east west north south central city state "
    "union american national international community act art sit cc pm am ca ny ma ct tx fl "
    "increase decrease change make set include add remove what which where how do does".split()
)
BEFORE_A_SCHOOL = {"at", "attend", "attending", "to", "for", "from", "by"}
Phrase = tuple[str, ...]


@dataclass(frozen=True)
class _Named:
    entries: tuple[int, ...]
    # Initials and short names ("Pace", "BU") can be ordinary words, so they need a hint.
    weak: bool


@lru_cache
def _phrases() -> tuple[dict[Phrase, _Named], frozenset[Phrase]]:
    """Every way to name a school, and which of those are also town names."""
    strong: dict[Phrase, set[int]] = defaultdict(set)
    weak: dict[Phrase, set[int]] = defaultdict(set)
    towns = frozenset(tuple(_words(e.campus.city)) for e in _catalog())
    groups: dict[str, set[int]] = defaultdict(set)
    for i, e in enumerate(_catalog()):
        groups[e.name.split("-")[0]].add(i)

    def add(name: str, entries: Iterable[int], *, short: bool = False) -> None:
        phrase = tuple(_words(name))
        if not phrase or " ".join(phrase) in STATES or (len(phrase) == 1 and len(phrase[0]) < 2):
            return
        # A name that is also a town may just mean the town.
        place = len(phrase) == 1 or short or phrase in towns
        if place and all(w in NOT_SCHOOLS for w in phrase):
            return
        (weak if place else strong)[phrase].update(entries)

    for i, e in enumerate(_catalog()):
        name = e.name
        base = name.split("-")[0]
        by_hand = not e.campus.id.startswith("ipeds-")
        # A name shared by several campuses means all of them, so the user is asked.
        same_school = groups[base] if by_hand or WHOLE_SCHOOL.search(name) else {i}
        add(base, groups[base])
        if by_hand:
            shorts = SHORT_NAMES.get(name, [])
            for short in shorts:
                add(short, groups[base], short=True)
            for school in [name, *shorts, _short_name(name) or name]:
                add(f"{school} {e.campus.campus_name}", {i})
                add(f"{school} {e.campus.city}", {i})
            for nickname in [*CAMPUS_NICKNAMES.get(e.campus.id, []), e.campus.campus_name]:
                if e.campus.campus_name in nickname and (
                    tuple(_words(nickname)) in towns or "School" in nickname
                ):
                    continue  # "Boston" or "School of Medicine" alone isn't one campus
                add(nickname, {i})
            continue
        add(name, same_school if WHOLE_SCHOOL.search(name) else {i})
        add(name.replace(" at ", " "), {i})
        if "-" in name and len(name.split("-", 1)[1].split()) > 1:
            add(name.split("-", 1)[1], {i})
        if name.startswith("University of California-"):
            add("UC " + name.split("-", 1)[1], {i})
        for alias in e.aliases:
            add(alias, same_school)
        if short_name := _short_name(base):
            add(short_name, groups[base], short=True)
    merged = {p: _Named(tuple(sorted(ids)), True) for p, ids in weak.items()}
    merged |= {p: _Named(tuple(sorted(ids)), False) for p, ids in strong.items()}
    return merged, towns


def is_town(name: str) -> bool:
    return tuple(_words(name)) in _phrases()[1]


def _short_name(name: str) -> str | None:
    match = re.fullmatch(r"(?:The )?(.+?) (?:University|College)", name)
    return match[1] if match else None


def campuses_mentioned(text: str, *, guess: bool = False) -> list[Campus]:
    """The campuses a sentence names. Several means the user has to choose.

    A short name that is also a town ("Boston", "Princeton") counts only after a word like "at".
    With `guess`, it counts anywhere, for when we are about to ask which campus they mean.
    """
    return read_campuses(text, guess=guess)[0]


# Between a school and the place that says which campus: "NYU in Manhattan", "BU's medical campus".
LINKS = {"in", "at", "the", "s", "on", "of"}


def read_campuses(text: str, *, guess: bool = False) -> tuple[list[Campus], str]:
    """The campuses named, and the text without their names."""
    phrases, towns = _phrases()
    # Dots go first, so "N.Y.U." is one word, as in the catalog.
    said = re.findall(r"[A-Za-z0-9]+", re.sub(r"[.'’]", "", text))
    words = [w.lower() for w in said]
    found: dict[int, None] = {}
    rest: list[str] = []
    start = 0
    while start < len(words):
        rest.append(said[start])
        for end in range(min(len(words), start + 10), start, -1):
            phrase = tuple(words[start:end])
            named = phrases.get(phrase)
            if named is None:
                continue
            before = words[start - 1] if start else ""
            if named.weak:
                hinted = before in BEFORE_A_SCHOOL or guess
                capital = said[start][0].isupper() or before == "near"
                if before == "in" or not (hinted or (capital and phrase not in towns)):
                    continue
            entries = named.entries
            place = end
            while place < len(words) and words[place] in LINKS:
                place += 1
            if place < len(words):
                there = [i for i in entries if words[place] in _catalog()[i].words]
                if there and len(there) < len(entries):
                    entries, end = tuple(there), place + 1
            found.update(dict.fromkeys(entries))
            rest[-1] = "|"
            start = end - 1
            break
        start += 1
    named_here = sorted((_catalog()[i] for i in found), key=lambda e: -e.size)
    return [e.campus for e in named_here], " ".join(rest)
