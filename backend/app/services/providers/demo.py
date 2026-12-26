"""Fictional demo listings and commute values. Never real, never live."""

import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from app.models.schemas import Campus, Commute, Listing, SourceKind, TravelMode
from app.services.providers.base import ProviderResult
from app.services.routing import CommuteResult

FIXTURE = Path(__file__).resolve().parents[2] / "fixtures" / "demo_listings.json"


@dataclass(frozen=True)
class _Entry:
    listing: Listing
    # campus id -> travel mode -> minutes (None when no route is available)
    commutes: dict[str, dict[str, int | None]]


@lru_cache
def _entries() -> list[_Entry]:
    data = json.loads(FIXTURE.read_text())
    return [
        _Entry(
            commutes=row.pop("demo_commutes"),
            listing=Listing.model_validate({**data["defaults"], **row}),
        )
        for row in data["listings"]
    ]


class DemoProvider:
    source_kind: SourceKind = "demo"

    def listings_for_campus(self, campus: Campus) -> ProviderResult:
        return ProviderResult([e.listing for e in _entries() if campus.id in e.commutes])

    def find_listings(self, ids: set[str]) -> list[Listing]:
        return [e.listing for e in _entries() if e.listing.id in ids]

    def get_commutes(
        self, listings: list[Listing], campus: Campus, mode: TravelMode
    ) -> CommuteResult:
        # Always the made-up values: real routes to fictional homes would mislead.
        times = {e.listing.id: e.commutes.get(campus.id, {}).get(mode) for e in _entries()}
        return CommuteResult(
            {
                x.id: Commute(
                    listing_id=x.id,
                    campus_id=campus.id,
                    mode=mode,
                    estimated_minutes=times[x.id],
                    method="demo_fixture",
                    status="unavailable" if times[x.id] is None else "available",
                    unavailable_reason="no_route" if times[x.id] is None else None,
                )
                for x in listings
            }
        )
