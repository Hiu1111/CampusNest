"""Commute estimates from a routing service, or an honest "unknown"."""

import json
import logging
import math
import sqlite3
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from datetime import time as clock_time
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal, Protocol
from zoneinfo import ZoneInfo

import httpx

from app.config import get_settings
from app.models.schemas import Campus, Commute, Listing, SourceError, TravelMode
from app.repositories.database import Database
from app.services.providers.remote import RemoteClient, RemoteError, RemoteLimits

logger = logging.getLogger(__name__)

MAX_ROUTED_PLACES = 20  # per search. Homes at one address share a route
CACHE_SECONDS = 7 * 24 * 3600
MAX_TRAVEL_MINUTES = 120  # the longest commute a user can ask for
# Listings are within 10 miles, so an hour is plenty. Two hours made the service search
# several states, which took up to 6 seconds.
MAX_DRIVING_MINUTES = 60
MAX_WALK_TO_STOP_MINUTES = 20
ARRIVAL = clock_time(9, 0)
WALK_ONLY = "Walking the whole way is fastest"

UnavailableReason = Literal["routing_off", "no_location", "no_route", "service_error", "over_limit"]


@dataclass
class CommuteResult:
    commutes: dict[str, Commute]
    errors: list[SourceError] = field(default_factory=list)


class Router(Protocol):
    def commutes(
        self, listings: list[Listing], campus: Campus, mode: TravelMode
    ) -> CommuteResult:
        """`listings` must be in order of promise: only the first ones are looked up."""
        ...


def unknown_commute(
    listing: Listing, campus: Campus, mode: TravelMode, reason: UnavailableReason
) -> Commute:
    return Commute(
        listing_id=listing.id,
        campus_id=campus.id,
        mode=mode,
        method="not_calculated",
        status="unavailable",
        unavailable_reason=reason,
    )


class NoRouter:
    """Used until the owner turns a routing service on."""

    def commutes(self, listings: list[Listing], campus: Campus, mode: TravelMode) -> CommuteResult:
        return CommuteResult(
            {x.id: unknown_commute(x, campus, mode, "routing_off") for x in listings}
        )


@dataclass(frozen=True)
class _Route:
    minutes: int | None
    meters: int | None
    assumption: str


class TransitousRouter:
    """Transitous, a community MOTIS server. One request covers a whole search.

    Contract: https://github.com/motis-project/motis/blob/master/openapi.yaml
    Usage policy: https://transitous.org/api/
    """

    NAME = "Transitous"

    def __init__(
        self,
        client: RemoteClient,
        database: Database,
        *,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self.client = client
        self.database = database
        self.clock = clock
        # One lookup at a time, so two searches for the same homes share one request.
        self._routing = threading.Lock()

    def commutes(self, listings: list[Listing], campus: Campus, mode: TravelMode) -> CommuteResult:
        with self._routing:
            return self._commutes(listings, campus, mode)

    def _commutes(self, listings: list[Listing], campus: Campus, mode: TravelMode) -> CommuteResult:
        result = CommuteResult({})
        located = []
        for listing in listings:
            if listing.latitude is None or listing.longitude is None:
                result.commutes[listing.id] = unknown_commute(listing, campus, mode, "no_location")
            else:
                located.append(listing)

        try:
            known = self._cached(located, campus, mode)
        except sqlite3.Error:
            logger.exception("Could not read saved routes")
            known = {}
        # The shortlist is fixed before looking at what is saved. Otherwise each refresh of
        # one search would look up the next 20 places.
        places: dict[str, list[Listing]] = {}
        for listing in located:
            places.setdefault(self._key(listing, campus, mode), []).append(listing)
        shortlist = set(list(places)[:MAX_ROUTED_PLACES])
        missing: list[Listing] = []
        first_at_place: list[Listing] = []
        for key, homes in places.items():
            if homes[0].id in known:
                continue
            if key in shortlist:
                first_at_place.append(homes[0])
                missing.extend(homes)
                continue
            for listing in homes:
                result.commutes[listing.id] = unknown_commute(listing, campus, mode, "over_limit")

        if missing:
            try:
                routes = self._fetch(first_at_place, campus, mode)
            except RemoteError as failure:
                result.errors.append(failure.error)
                for listing in missing:
                    result.commutes[listing.id] = unknown_commute(
                        listing, campus, mode, "service_error"
                    )
            else:
                now = self.clock()
                for first, route in zip(first_at_place, routes, strict=True):
                    for listing in places[self._key(first, campus, mode)]:
                        known[listing.id] = (route, now)
                self._save(first_at_place, routes, campus, mode, now)

        for listing in located:
            if listing.id in known:
                route, calculated_at = known[listing.id]
                found = route.minutes is not None
                assumption = route.assumption
                if listing.location_precision == "area":
                    assumption += ", from the middle of the area"
                result.commutes[listing.id] = Commute(
                    listing_id=listing.id,
                    campus_id=campus.id,
                    mode=mode,
                    estimated_minutes=route.minutes,
                    walk_only=found and route.assumption == WALK_ONLY,
                    distance_meters=route.meters,
                    method="routing_service",
                    provider=self.NAME,
                    calculated_at=datetime.fromtimestamp(calculated_at, UTC),
                    assumption=assumption,
                    status="available" if found else "unavailable",
                    unavailable_reason=None if found else "no_route",
                )
        return result

    def _fetch(self, listings: list[Listing], campus: Campus, mode: TravelMode) -> list[_Route]:
        params: dict[str, Any] = {
            "one": "{:.5f};{:.5f}".format(*_destination(campus, mode)),
            "many": ",".join(f"{x.latitude:.5f};{x.longitude:.5f}" for x in listings),
            "arriveBy": "true",  # many homes to one campus
            "maxMatchingDistance": 250,
        }
        if mode == "transit":
            arrival = next_tuesday(self.clock(), campus)
            body = self.client.get_json(
                "/api/experimental/one-to-many-intermodal",
                {
                    **params,
                    "time": arrival.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "maxTravelTime": MAX_TRAVEL_MINUTES,
                    # The service otherwise ignores walks over 30 minutes, and offers a
                    # 105 minute detour in place of a 31 minute walk.
                    "maxDirectTime": MAX_TRAVEL_MINUTES * 60,
                    "maxPreTransitTime": MAX_WALK_TO_STOP_MINUTES * 60,
                    "maxPostTransitTime": MAX_WALK_TO_STOP_MINUTES * 60,
                },
            )
        else:
            body = self.client.get_json(
                "/api/v1/one-to-many",
                {
                    **params,
                    "mode": "WALK" if mode == "walking" else "CAR",
                    "max": 60 * (MAX_TRAVEL_MINUTES if mode == "walking" else MAX_DRIVING_MINUTES),
                    "withDistance": "true",
                },
            )
        try:
            if mode == "transit":
                routes = self._transit_routes(body, arrival)
            else:
                assumption = "Walking pace"
                if mode == "driving":
                    assumption = "Without traffic or parking"
                    if campus.driving_entrance:
                        assumption += f", to {campus.driving_entrance.label}"
                routes = [_street_route(entry, assumption) for entry in body]
            if len(routes) != len(listings):
                raise ValueError("wrong number of routes")
        except (AttributeError, KeyError, TypeError, ValueError, OverflowError) as error:
            raise RemoteError(
                SourceError(
                    provider=self.client.provider,
                    code="bad_response",
                    message="The travel time service sent data we couldn’t read.",
                )
            ) from error
        return routes

    @staticmethod
    def _transit_routes(body: Any, arrival: datetime) -> list[_Route]:
        when = f"Arriving by 9:00 AM on {arrival:%a, %b} {arrival.day}"
        routes = []
        for street, options in zip(
            body["street_durations"], body["transit_durations"], strict=True
        ):
            walk = _street_route(street, WALK_ONLY).minutes
            rides = [_minutes(option["duration"]) for option in options]
            ride = min(rides, default=None)
            if walk is not None and (ride is None or walk <= ride):
                routes.append(_Route(walk, None, WALK_ONLY))
            else:
                routes.append(_Route(ride, None, when))
        return routes

    def _key(self, listing: Listing, campus: Campus, mode: TravelMode) -> str:
        latitude, longitude = _destination(campus, mode)
        # Change the number when requests change, so old answers aren't reused.
        return (
            f"transitous2|{mode}|{listing.latitude:.5f},{listing.longitude:.5f}"
            f"|{latitude:.5f},{longitude:.5f}"
        )

    def _cached(
        self, listings: list[Listing], campus: Campus, mode: TravelMode
    ) -> dict[str, tuple[_Route, float]]:
        found = {}
        with self.database.connect() as db:
            for listing in listings:
                row = db.execute(
                    "SELECT data, calculated_at FROM routes WHERE key = ? AND calculated_at > ?",
                    (self._key(listing, campus, mode), self.clock() - CACHE_SECONDS),
                ).fetchone()
                if row:
                    found[listing.id] = (_Route(**json.loads(row[0])), row[1])
        return found

    def _save(
        self,
        listings: list[Listing],
        routes: list[_Route],
        campus: Campus,
        mode: TravelMode,
        now: float,
    ) -> None:
        try:
            with self.database.connect() as db:
                db.execute("DELETE FROM routes WHERE calculated_at <= ?", (now - CACHE_SECONDS,))
                db.executemany(
                    "INSERT OR REPLACE INTO routes VALUES (?, ?, ?)",
                    [
                        (self._key(x, campus, mode), json.dumps(vars(r)), now)
                        for x, r in zip(listings, routes, strict=True)
                    ],
                )
        except sqlite3.Error:
            logger.exception("Could not save routes")  # the estimates are still good


def _destination(campus: Campus, mode: TravelMode) -> tuple[float, float]:
    place = campus.driving_entrance if mode == "driving" else None
    return (place.latitude, place.longitude) if place else (campus.latitude, campus.longitude)


def _minutes(seconds: float) -> int:
    if isinstance(seconds, bool) or not isinstance(seconds, int | float) or seconds < 0:
        raise ValueError("bad duration")
    # Round up, so a 30.2 minute trip never passes a 30 minute limit.
    return math.ceil(seconds / 60)


def _street_route(entry: dict[str, Any], assumption: str) -> _Route:
    # MOTIS sends an empty object when it finds no path.
    seconds, meters = entry.get("duration"), entry.get("distance")
    if seconds is None:
        return _Route(None, None, assumption)
    return _Route(_minutes(seconds), None if meters is None else round(meters), assumption)


def next_tuesday(now: float, campus: Campus) -> datetime:
    """9:00 AM on the next Tuesday at the campus: an ordinary class-day morning."""
    zone = ZoneInfo(campus.timezone)
    today = datetime.fromtimestamp(now, zone).date()
    days_ahead = (1 - today.weekday()) % 7 or 7
    return datetime.combine(today + timedelta(days=days_ahead), ARRIVAL, zone)


@lru_cache
def _transitous(contact: str, database_path: Path, daily_limit: int) -> TransitousRouter:
    # Cached so that every search shares one connection pool and one rate limiter.
    database = Database(database_path)
    http = httpx.Client(
        base_url="https://api.transitous.org",
        headers={"User-Agent": f"CampusNest/1.0 ({contact})"},
    )
    limits = RemoteLimits(
        requests_per_month=1000,
        requests_per_day=daily_limit,
        requests_per_second=2,
        max_attempts=2,
        request_timeout_seconds=6,
        total_timeout_seconds=7.5,
        failure_pause_seconds=60,
    )
    client = RemoteClient("transitous", http, database, limits, label="travel time service")
    return TransitousRouter(client, database)


def get_router() -> Router:
    settings = get_settings()
    if settings.routing_provider == "none":
        return NoRouter()
    return _transitous(
        settings.routing_contact, settings.database_path, settings.routing_daily_limit
    )
