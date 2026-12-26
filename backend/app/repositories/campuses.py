"""Curated campus catalog. Add a school by adding a row to fixtures/campuses.json."""

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Protocol

from app.models.schemas import Campus

CATALOG = Path(__file__).resolve().parents[1] / "fixtures" / "campuses.json"
IGNORED_WORDS = {"of", "the", "at", "and"}


def _words(text: str) -> list[str]:
    text = re.sub(r"[.'’]", "", text.lower())
    return re.findall(r"[a-z0-9]+", text)


@lru_cache
def _catalog() -> list[tuple[Campus, frozenset[str]]]:
    entries = []
    for row in json.loads(CATALOG.read_text()):
        aliases = row.pop("aliases")
        campus = Campus.model_validate(row)
        text = " ".join(
            [campus.university_name, campus.campus_name, campus.city, campus.state, *aliases]
        )
        entries.append((campus, frozenset(_words(text))))
    return entries


class CampusProvider(Protocol):
    """Finds campuses. A geocoding service could implement this later."""

    def find(self, query: str) -> list[Campus]:
        """Every campus the query could mean. The caller must let the user choose."""

    def get(self, campus_id: str) -> Campus | None: ...


class CatalogCampusProvider:
    def find(self, query: str) -> list[Campus]:
        return find_campuses(query)

    def get(self, campus_id: str) -> Campus | None:
        return next((c for c, _ in _catalog() if c.id == campus_id), None)


def find_campuses(query: str) -> list[Campus]:
    """Campuses where every query word starts some catalog word. Empty query lists all."""
    terms = [w for w in _words(query) if w not in IGNORED_WORDS]
    if query.strip() and not terms:
        return []
    return [
        campus
        for campus, words in _catalog()
        if all(any(w.startswith(t) for w in words) for t in terms)
    ]


# Words that appear in ordinary sentences too, so they don't point to a campus.
COMMON_WORDS = {
    "university", "school", "college", "campus", "main", "new", "york", "square", "village",
    "engineering", "california", "massachusetts", "ny", "ma", "ct", "ca",
}  # fmt: skip


def campuses_mentioned(text: str) -> list[Campus]:
    """The campuses a sentence names most of. Several means the user has to choose."""
    said = set(_words(text)) - COMMON_WORDS - IGNORED_WORDS
    scores = [(len(said & words), campus) for campus, words in _catalog()]
    best = max(score for score, _ in scores)
    return [campus for score, campus in scores if best and score == best]
