"""Active rental listings from RentCast (https://developers.rentcast.io).

RentCast doesn't stop at the free plan's 50 requests a month: it bills each one after that.
So the limit here is ours, and nothing in the settings can raise it past the free allowance.
"""

import hashlib
import logging
import math
from datetime import UTC, date, datetime
from functools import lru_cache
from pathlib import Path
from statistics import median
from typing import Any
from urllib.parse import urlsplit

import httpx
from pydantic import SecretStr

from app.models.schemas import Campus, HousingType, Listing, RentScope, SourceKind, TravelMode
from app.repositories.campuses import CampusProvider, CatalogCampusProvider
from app.repositories.database import Database
from app.services.dedup import normalize_address
from app.services.providers.base import ProviderResult
from app.services.providers.remote import RemoteClient, RemoteLimits
from app.services.routing import CommuteResult, Router

logger = logging.getLogger(__name__)

PATH = "/v1/listings/rental/long-term"
PAGE_SIZE = 500  # the most RentCast returns for one request
DAY = 24 * 3600

# Straight-line miles. RentCast returns the 500 most recently seen, so a small area keeps
# busy cities from being filled with homes far from campus. Never shown as a commute.
DEFAULT_RADIUS_MILES = 5
RADIUS_MILES = {
    "nyu-tandon": 1,  # any wider crosses the river, and Manhattan fills all 500 places
    "nyu-washington-square": 2,
    "northeastern-boston": 2,
    "uconn-storrs": 10,
}

# Above this, RentCast is describing the whole building ("Apt 3" with 18 bedrooms).
MAX_BEDROOMS = 8

# Co-living rooms are listed as whole apartments: "6 bedrooms", 80 square feet, $1,310. Two
# signs give them away: too little space per bedroom, or rent under half what a studio or
# 1-bedroom usually costs nearby. Either one means we don't know what the rent covers.
MIN_SQUARE_FEET_PER_BEDROOM = 120
MIN_SHARE_OF_SMALL_HOME_RENT = 0.5
MIN_HOMES_TO_COMPARE = 10

HOME_NOUN = {
    "Single Family": "house",
    "Condo": "condo",
    "Townhouse": "townhouse",
    "Manufactured": "manufactured home",
    "Multi-Family": "home in a 2 to 4 unit building",
    "Apartment": "apartment",
}


def limits(monthly_limit: int) -> RemoteLimits:
    return RemoteLimits(
        requests_per_month=monthly_limit,
        requests_per_second=2,
        max_pages=1,
        max_attempts=1,  # a retry could be billed too
        request_timeout_seconds=8,
        total_timeout_seconds=8.5,
        # Seven campuses refreshed weekly come to at most 35 requests in 31 days.
        cache_ttl_seconds=7 * DAY,
        # After that, an old copy is used only when a refresh isn't possible.
        cache_keep_seconds=30 * DAY,
        failure_pause_seconds=300,
    )


class RentCastProvider:
    source_kind: SourceKind = "rentcast"

    def __init__(self, client: RemoteClient, router: Router, campuses: CampusProvider) -> None:
        self.client = client
        self.router = router
        self.campuses = campuses

    @staticmethod
    def _query(campus: Campus) -> dict[str, Any]:
        # Only the campus goes to RentCast, never what the user is searching for. It also
        # means every search near one campus shares one saved response.
        return {
            "latitude": campus.latitude,
            "longitude": campus.longitude,
            "radius": RADIUS_MILES.get(campus.id, DEFAULT_RADIUS_MILES),
            "status": "Active",
        }

    def listings_for_campus(self, campus: Campus) -> ProviderResult:
        query = self._query(campus)
        page = self.client.get_pages(PATH, query, PAGE_SIZE)
        listings, skipped = _normalize_all(page.rows)
        listings, repeats = _merge_repeats(listings)
        miles = "1 mile" if query["radius"] == 1 else f"{query['radius']} miles"
        notes = [f"Covers homes within {miles} of campus in a straight line."]
        if len(page.rows) >= PAGE_SIZE:
            notes.append(
                f"RentCast sends at most {PAGE_SIZE} homes at a time, so there may be more."
            )
        if skipped:
            notes.append(
                f"{skipped} left out because RentCast gave no usable rent, address or date, "
                "or it looked like business space."
            )
        if repeats:
            notes.append(f"{repeats} repeated under another town name, so each is shown once.")
        return ProviderResult(
            listings,
            [page.error] if page.error else [],
            notes,
            datetime.fromtimestamp(page.fetched_at, UTC) if page.fetched_at else None,
        )

    def find_listings(self, ids: set[str]) -> list[Listing]:
        """Looks through saved responses only, so it never costs a request."""
        found: dict[str, Listing] = {}
        for campus in self.campuses.find(""):
            rows = self.client.saved_page(PATH, self._query(campus), PAGE_SIZE)
            for listing in _normalize_all(rows)[0]:
                if listing.id in ids:
                    found[listing.id] = listing
            if len(found) == len(ids):
                break
        return list(found.values())

    def get_commutes(
        self, listings: list[Listing], campus: Campus, mode: TravelMode
    ) -> CommuteResult:
        return self.router.commutes(listings, campus, mode)


def _normalize_all(rows: list[dict[str, Any]]) -> tuple[list[Listing], int]:
    listings, skipped = [], 0
    for row in rows:
        try:
            listings.append(normalize(row))
        except (KeyError, TypeError, ValueError, OverflowError) as error:
            skipped += 1
            # The error type only: rows can hold agents' contact details.
            logger.warning("Skipped a RentCast row: %s", type(error).__name__)
    return _doubt_low_rents(listings), skipped


def _doubt_low_rents(listings: list[Listing]) -> list[Listing]:
    """Rents too low to believe would otherwise score best. They may be rooms or mistakes."""
    small = [x.rent_cents for x in listings if x.bedrooms in (0, 1)]
    if len(small) < MIN_HOMES_TO_COMPARE:
        return listings
    floor = median(small) * MIN_SHARE_OF_SMALL_HOME_RENT
    return [
        x.model_copy(update={"rent_scope": "unknown"})
        if x.rent_scope == "whole_unit" and x.rent_cents < floor
        else x
        for x in listings
    ]


def _merge_repeats(listings: list[Listing]) -> tuple[list[Listing], int]:
    """Drop homes RentCast repeats under two IDs because two agents' databases name the town
    differently ("Cos Cob" and "Greenwich"). Keeps the most recently seen."""
    kept: dict[tuple[object, ...], list[Listing]] = {}
    for home in sorted(listings, key=lambda x: x.source_checked_at, reverse=True):
        street = normalize_address(home.address_or_area.rsplit(",", 2)[0])
        twins = kept.setdefault((street, home.rent_cents, home.bedrooms), [])
        if not any(_close(home, twin) for twin in twins):
            twins.append(home)
    ids = {home.id for twins in kept.values() for home in twins}
    return [x for x in listings if x.id in ids], len(listings) - len(ids)


def _close(a: Listing, b: Listing) -> bool:
    """Within about a mile, so the same street name in another town doesn't count."""
    if a.latitude is None or a.longitude is None or b.latitude is None or b.longitude is None:
        return False
    return abs(a.latitude - b.latitude) < 0.015 and abs(a.longitude - b.longitude) < 0.015


def normalize(row: dict[str, Any]) -> Listing:
    """One RentCast record as a Listing. Raises if a required fact is missing.

    Anything RentCast leaves out stays None. Its HOA fee is left out too: owners pay it,
    and the listing doesn't say whether a renter would.
    """
    external_id, address = _text(row.get("id")), _text(row.get("formattedAddress"))
    rent, status = _number(row.get("price")), row.get("status")
    if not external_id or not address or not rent or status not in ("Active", "Inactive"):
        raise ValueError("missing id, address, rent or status")
    bedrooms = _number(row.get("bedrooms"))
    bathrooms = _number(row.get("bathrooms"))
    unit = (_text(row.get("addressLine2")) or "").lower()
    if "commercial" in unit or (
        not bedrooms and not bathrooms and row.get("propertyType") != "Apartment"
    ):
        # Offices turn up in RentCast as studio "houses" with no bathroom.
        raise ValueError("business space")
    if bedrooms is not None and (not bedrooms.is_integer() or bedrooms > MAX_BEDROOMS):
        bedrooms = None
    latitude, longitude = _number(row.get("latitude")), _number(row.get("longitude"), signed=True)
    if latitude is None or longitude is None:
        latitude = longitude = None
    # RentCast has no type for rooms or shares. An address ending "Rm 4" is the only sign.
    is_room = unit.startswith(("rm ", "room "))
    housing_type: HousingType = "studio" if bedrooms == 0 else "entire_home"
    rent_scope: RentScope = "whole_unit"
    square_feet = _number(row.get("squareFootage"))
    if is_room:
        housing_type, rent_scope = "private_room", "per_person"
    elif (
        bedrooms
        and bedrooms >= 2
        and square_feet
        and square_feet / bedrooms < MIN_SQUARE_FEET_PER_BEDROOM
    ):
        rent_scope = "unknown"
    agent, office = _contact(row.get("listingAgent")), _contact(row.get("listingOffice"))
    mls_name, mls_number = _text(row.get("mlsName")), _text(row.get("mlsNumber"))
    return Listing(
        id="rentcast-" + hashlib.sha256(external_id.encode()).hexdigest()[:16],
        provider="rentcast",
        source_name="RentCast",
        external_id=external_id,
        title=_title(row, bedrooms, address, is_room),
        address_or_area=address,
        latitude=latitude,
        longitude=longitude,
        location_precision="exact" if latitude is not None else None,
        housing_type=housing_type,
        rent_scope=rent_scope,
        rent_cents=round(rent * 100),
        rent_period="month",
        bedrooms=None if bedrooms is None else int(bedrooms),
        bathrooms=bathrooms,
        listing_status="listed" if status == "Active" else "unavailable",
        listed_on=_day(row.get("listedDate")),
        source_checked_at=_moment(row["lastSeenDate"]),
        listed_by=office["name"] or agent["name"],
        contact_phone=office["phone"] or agent["phone"],
        contact_url=office["website"] or agent["website"],
        mls_number=f"{mls_name or 'MLS'} {mls_number}" if mls_number else None,
        source_kind="rentcast",
    )


def _title(row: dict[str, Any], bedrooms: float | None, address: str, is_room: bool) -> str:
    """Built from the record's own facts, because RentCast has no listing titles."""
    noun = HOME_NOUN.get(str(row.get("propertyType")), "home")
    if is_room:
        kind = "Room"
    elif bedrooms == 0:
        kind = "Studio"
    elif bedrooms is None:
        kind = noun[0].upper() + noun[1:]
    else:
        kind = f"{int(bedrooms)}-bedroom {noun}"
    street = _text(row.get("addressLine1")) or address
    unit = _text(row.get("addressLine2"))
    return f"{kind}, {street}{f' {unit}' if unit else ''}"


def _text(value: Any) -> str | None:
    return value.strip()[:300] or None if isinstance(value, str) else None


def _number(value: Any, *, signed: bool = False) -> float | None:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    number = float(value)
    if not math.isfinite(number) or abs(number) > 1_000_000 or (number < 0 and not signed):
        return None
    return number


def _moment(value: Any) -> datetime:
    moment = datetime.fromisoformat(value)
    if moment.year < 2000:
        raise ValueError("implausible date")
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


def _day(value: Any) -> date | None:
    try:
        return _moment(value).date()
    except (TypeError, ValueError):
        return None


def _contact(value: Any) -> dict[str, str | None]:
    details = value if isinstance(value, dict) else {}
    phone = "".join(c for c in _text(details.get("phone")) or "" if c.isdigit()).removeprefix("1")
    website = _text(details.get("website"))
    try:
        parts = urlsplit(website or "")
        safe = parts.scheme in ("http", "https") and bool(parts.hostname) and not parts.username
    except ValueError:
        safe = False
    return {
        "name": _text(details.get("name")),
        "phone": phone if len(phone) == 10 else None,
        "website": website if safe else None,
    }


@lru_cache
def _client(api_key: SecretStr, database_path: Path, monthly_limit: int) -> RemoteClient:
    # Cached so that every search shares one lock, one rate limit and one connection pool.
    http = httpx.Client(
        base_url="https://api.rentcast.io",
        headers={"X-Api-Key": api_key.get_secret_value(), "Accept": "application/json"},
    )
    return RemoteClient(
        "rentcast",
        http,
        Database(database_path),
        limits(monthly_limit),
        label="RentCast listing service",
        empty_on_404=True,  # RentCast's way of saying nothing matched
    )


def rentcast_provider(
    api_key: SecretStr, database_path: Path, monthly_limit: int, router: Router
) -> RentCastProvider:
    return RentCastProvider(
        _client(api_key, database_path, monthly_limit), router, CatalogCampusProvider()
    )
