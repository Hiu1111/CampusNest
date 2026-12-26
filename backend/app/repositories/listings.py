"""Stores normalized listings and finds the ones near a campus."""

from dataclasses import dataclass
from datetime import UTC
from math import asin, cos, radians, sin, sqrt

from app.models.schemas import Campus, Listing
from app.repositories.database import Database

# Straight-line distance, used only to pick candidates. It is never shown as a commute.
SEARCH_RADIUS_MILES = 10
MILES_PER_DEGREE = 69.0


@dataclass(frozen=True)
class StoredListing:
    listing: Listing
    # Set when the source ties the listing to a campus instead of giving coordinates.
    campus_id: str | None


class ListingRepository:
    def __init__(self, database: Database) -> None:
        self.database = database

    def save(self, items: list[StoredListing]) -> int:
        """Insert or update all rows in one transaction. Never replaces newer data with older."""
        with self.database.connect() as db:
            return sum(
                db.execute(
                    """
                    INSERT INTO listings VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT (id) DO UPDATE SET
                        campus_id = excluded.campus_id,
                        latitude = excluded.latitude,
                        longitude = excluded.longitude,
                        source_checked_at = excluded.source_checked_at,
                        data = excluded.data
                    WHERE excluded.source_checked_at >= listings.source_checked_at
                    """,
                    (
                        item.listing.id,
                        item.listing.provider,
                        item.campus_id,
                        item.listing.latitude,
                        item.listing.longitude,
                        item.listing.source_checked_at.astimezone(UTC).strftime(
                            "%Y-%m-%dT%H:%M:%SZ"
                        ),
                        item.listing.model_dump_json(exclude={"monthly_rent_cents"}),
                    ),
                ).rowcount
                for item in items
            )

    def near(self, campus: Campus) -> list[Listing]:
        lat_margin = SEARCH_RADIUS_MILES / MILES_PER_DEGREE
        lon_margin = lat_margin / cos(radians(campus.latitude))
        with self.database.connect() as db:
            rows = db.execute(
                """
                SELECT campus_id, data FROM listings
                WHERE campus_id = ?
                   OR (latitude BETWEEN ? AND ? AND longitude BETWEEN ? AND ?)
                ORDER BY id
                """,
                (
                    campus.id,
                    campus.latitude - lat_margin,
                    campus.latitude + lat_margin,
                    campus.longitude - lon_margin,
                    campus.longitude + lon_margin,
                ),
            ).fetchall()
        found = []
        for campus_id, data in rows:
            listing = Listing.model_validate_json(data)
            if campus_id == campus.id or miles_between(campus, listing) <= SEARCH_RADIUS_MILES:
                found.append(listing)
        return found

    def get(self, listing_id: str) -> Listing | None:
        with self.database.connect() as db:
            row = db.execute("SELECT data FROM listings WHERE id = ?", (listing_id,)).fetchone()
        return Listing.model_validate_json(row[0]) if row else None


def miles_between(campus: Campus, listing: Listing) -> float:
    if listing.latitude is None or listing.longitude is None:
        return float("inf")
    lat1, lon1, lat2, lon2 = map(
        radians, (campus.latitude, campus.longitude, listing.latitude, listing.longitude)
    )
    h = sin((lat2 - lat1) / 2) ** 2 + cos(lat1) * cos(lat2) * sin((lon2 - lon1) / 2) ** 2
    return 2 * 3958.8 * asin(sqrt(h))
