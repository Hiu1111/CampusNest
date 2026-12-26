from dataclasses import dataclass, field
from datetime import datetime
from typing import Protocol

from app.models.schemas import Campus, Listing, SourceError, SourceKind, TravelMode
from app.services.routing import CommuteResult


@dataclass
class ProviderResult:
    """Listings plus anything that went wrong. Both can be non-empty: partial results."""

    listings: list[Listing]
    errors: list[SourceError] = field(default_factory=list)
    # Limits of the source worth telling the user about. Not failures.
    notes: list[str] = field(default_factory=list)
    # When the data was requested from a live source.
    fetched_at: datetime | None = None


class ListingProvider(Protocol):
    source_kind: SourceKind

    def listings_for_campus(self, campus: Campus) -> ProviderResult:
        """Normalized candidates. Failures are reported in the result, never raised."""

    def find_listings(self, ids: set[str]) -> list[Listing]:
        """The ones we hold, in any order. Never makes an outside request."""

    def get_commutes(
        self, listings: list[Listing], campus: Campus, mode: TravelMode
    ) -> CommuteResult:
        """A commute for every listing given, with status "unavailable" where unknown."""
