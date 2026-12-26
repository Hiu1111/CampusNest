"""Simulated services for tests and the benchmark. All data is invented.

The real RentCast and Transitous adapters run on top of these, with their real caching,
limits and parsing. Only the network is replaced.
"""

import random
import time
from pathlib import Path
from typing import Any

import httpx

from app.models.schemas import Campus
from app.repositories.campuses import CatalogCampusProvider
from app.repositories.database import Database
from app.services.providers.rentcast import RentCastProvider, limits
from app.services.providers.remote import RemoteClient, RemoteLimits
from app.services.routing import TransitousRouter

CAMPUSES = CatalogCampusProvider()


def rows(campus: Campus, count: int = 500, seed: int = 4) -> list[dict[str, Any]]:
    """Clean RentCast-shaped rows, one address each, so the right answer is easy to work out."""
    chance = random.Random(seed)
    made = []
    for n in range(count):
        bedrooms = chance.choice([0, 1, 1, 2, 3])
        made.append(
            {
                "id": f"mock-{n}",
                "formattedAddress": f"{n + 1} Mock St, {campus.city}, {campus.state}",
                "addressLine1": f"{n + 1} Mock St",
                "latitude": campus.latitude + chance.uniform(-0.04, 0.04),
                "longitude": campus.longitude + chance.uniform(-0.05, 0.05),
                "propertyType": "Apartment",
                "bedrooms": bedrooms,
                "bathrooms": 1,
                "squareFootage": 500 + 300 * bedrooms,
                "status": "Active",
                "price": chance.randrange(1500, 2900, 5) + 500 * bedrooms,
                "listedDate": "2026-12-01T00:00:00.000Z",
                "lastSeenDate": "2026-12-24T03:00:00.000Z",
            }
        )
    return made


def seconds_to_campus(latitude: float, longitude: float, campus: Campus) -> int:
    """The simulated service's answer: a made-up but repeatable travel time."""
    miles = (
        ((latitude - campus.latitude) * 69) ** 2 + ((longitude - campus.longitude) * 52) ** 2
    ) ** 0.5
    return round(300 + miles * 600)


class World:
    """One campus with simulated services that can be slow or broken."""

    def __init__(self, folder: Path, campus_id: str = "nyu-tandon", count: int = 500) -> None:
        campus = CAMPUSES.get(campus_id)
        assert campus is not None
        self.campus = campus
        self.rows = rows(campus, count)
        self.listing_calls = self.routing_calls = 0
        self.listing_delay = self.routing_delay = 0.0
        self.listing_reply: httpx.Response | Exception | None = None
        self.routing_reply: httpx.Response | Exception | None = None
        self.folder = folder
        self.restart()

    def restart(self, name: str = "world") -> None:
        """A new name means empty databases, so nothing is saved from earlier."""
        routes = Database(self.folder / f"{name}-routes.db")
        # Generous limits: the benchmark isn't about them, and tests cover them elsewhere.
        roomy = RemoteLimits(
            requests_per_month=100_000, requests_per_second=100_000, max_attempts=1
        )
        router = TransitousRouter(
            RemoteClient(
                "transitous",
                _http(self._routing),
                routes,
                roomy,
                label="travel time service",
            ),
            routes,
        )
        self.provider = RentCastProvider(
            RemoteClient(
                "rentcast",
                _http(self._listings),
                Database(self.folder / f"{name}-rentcast.db"),
                limits(40),
                label="RentCast listing service",
                empty_on_404=True,
            ),
            router,
            CAMPUSES,
        )

    def _listings(self, request: httpx.Request) -> httpx.Response:
        self.listing_calls += 1
        time.sleep(self.listing_delay)
        return _reply(self.listing_reply) or httpx.Response(200, json=self.rows)

    def _routing(self, request: httpx.Request) -> httpx.Response:
        self.routing_calls += 1
        time.sleep(self.routing_delay)
        planned = _reply(self.routing_reply)
        if planned:
            return planned
        times = [
            {"duration": seconds_to_campus(*map(float, place.split(";")), self.campus)}
            for place in request.url.params["many"].split(",")
        ]
        if "intermodal" in request.url.path:
            return httpx.Response(
                200, json={"street_durations": times, "transit_durations": [[] for _ in times]}
            )
        return httpx.Response(200, json=[{**t, "distance": 1000} for t in times])


def _reply(planned: httpx.Response | Exception | None) -> httpx.Response | None:
    if isinstance(planned, Exception):
        raise planned
    return planned


def _http(handler: Any) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler), base_url="https://mock.example")
