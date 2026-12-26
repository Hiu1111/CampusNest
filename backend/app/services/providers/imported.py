"""Listings the owner imported from a source they are authorized to use."""

import logging
import sqlite3

from app.models.schemas import Campus, Listing, SourceError, SourceKind, TravelMode
from app.repositories.listings import ListingRepository
from app.services.providers.base import ProviderResult
from app.services.routing import CommuteResult, Router

logger = logging.getLogger(__name__)


class ImportedProvider:
    source_kind: SourceKind = "imported"

    def __init__(self, repository: ListingRepository, router: Router) -> None:
        self.repository = repository
        self.router = router

    def listings_for_campus(self, campus: Campus) -> ProviderResult:
        try:
            return ProviderResult(self.repository.near(campus))
        except (sqlite3.Error, ValueError):  # ValueError: a stored row no longer validates
            logger.exception("Could not read imported listings")
            error = SourceError(
                provider="imported",
                code="storage",
                message="We couldn’t read the imported listings.",
            )
            return ProviderResult([], [error])

    def find_listings(self, ids: set[str]) -> list[Listing]:
        return [found for i in ids if (found := self.repository.get(i))]

    def get_commutes(
        self, listings: list[Listing], campus: Campus, mode: TravelMode
    ) -> CommuteResult:
        return self.router.commutes(listings, campus, mode)
