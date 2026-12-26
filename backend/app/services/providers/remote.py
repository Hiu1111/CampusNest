"""Shared HTTP plumbing for outside services: paging, limits, retries and caching.

The routing service and RentCast use it. The cache and the request count
live in SQLite so that restarting the server can't spend the quota twice.
"""

import hashlib
import json
import logging
import sqlite3
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import httpx

from app.models.schemas import SourceError
from app.repositories.database import Database

logger = logging.getLogger(__name__)

QUOTA_WINDOW_SECONDS = 31 * 24 * 3600
DAY_SECONDS = 24 * 3600
MAX_RETRY_WAIT_SECONDS = 3.0


@dataclass(frozen=True)
class RemoteLimits:
    # Every attempt counts, including retries. Rolling 31 days, so it can't exceed a
    # provider's monthly allowance whatever day the billing period starts.
    requests_per_month: int
    # Over a rolling 24 hours, for services whose rules are daily.
    requests_per_day: int | None = None
    requests_per_second: float = 5
    max_pages: int = 3
    max_attempts: int = 3
    request_timeout_seconds: float = 4
    # For the whole call. The browser gives up at 10 seconds.
    total_timeout_seconds: float = 8
    cache_ttl_seconds: float = 24 * 3600
    # How long an expired copy is kept, for use only when a refresh fails.
    cache_keep_seconds: float = 0
    # After a failure, repeat it for this long instead of spending another request.
    failure_pause_seconds: float = 0


@dataclass
class PagedRows:
    rows: list[dict[str, Any]]
    # When the oldest page was fetched, so cached data is never shown as fresh.
    fetched_at: float | None
    error: SourceError | None


class ServiceFailure(Exception):
    def __init__(self, code: Any, message: str) -> None:
        self.code, self.message = code, message


class RemoteError(Exception):
    def __init__(self, error: SourceError) -> None:
        super().__init__(error.message)
        self.error = error


class RemoteClient:
    def __init__(
        self,
        provider: str,
        client: httpx.Client,
        database: Database,
        limits: RemoteLimits,
        *,
        label: str = "listing source",
        empty_on_404: bool = False,
        clock: Callable[[], float] = time.time,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self.provider = provider
        self.client = client
        self.database = database
        self.limits = limits
        self.label = label
        self.clock = clock
        self.sleep = sleep
        self.empty_on_404 = empty_on_404
        # One paged request at a time, so two searches for the same thing share one request.
        self._fetching = threading.Lock()
        self._paused: tuple[float, ServiceFailure] | None = None
        self._throttle = threading.Lock()
        self._next_slot = 0.0

    def get_json(self, path: str, params: dict[str, Any]) -> Any:
        """One uncached request, for callers that keep their own cache. Raises RemoteError."""
        deadline = self.clock() + self.limits.total_timeout_seconds
        try:
            return self._unless_paused(lambda: self._request(path, params, deadline))
        except ServiceFailure as failure:
            raise RemoteError(self._error(failure)) from failure
        except sqlite3.Error as error:
            raise RemoteError(self._error(self._storage_failure())) from error

    def _error(self, failure: ServiceFailure) -> SourceError:
        return SourceError(provider=self.provider, code=failure.code, message=failure.message)

    def _storage_failure(self) -> ServiceFailure:
        return ServiceFailure("storage", f"We couldn’t read our saved data for the {self.label}.")

    def get_pages(self, path: str, params: dict[str, Any], page_size: int) -> PagedRows:
        """Fetch pages by limit/offset. If one fails, return the pages before it and the error."""
        deadline = self.clock() + self.limits.total_timeout_seconds
        result = PagedRows([], None, None)
        for page in range(self.limits.max_pages):
            query = {**params, "limit": page_size, "offset": page * page_size}
            failure = None
            try:
                rows, fetched_at, failure = self._get(path, query, deadline)
            except ServiceFailure as failed:
                result.error = self._error(failed)
                break
            except sqlite3.Error:
                # Without the request count we can't stay inside the quota, so stop.
                result.error = self._error(self._storage_failure())
                break
            result.rows.extend(rows)
            result.fetched_at = min(fetched_at, result.fetched_at or fetched_at)
            if failure:
                result.error = self._error(failure)
                break
            if len(rows) < page_size:
                break
        return result

    def saved_rows(self) -> list[list[dict[str, Any]]]:
        """Every saved page, newest first, however old. Never makes a request."""
        with self.database.connect() as db:
            saved = db.execute("SELECT body FROM provider_cache ORDER BY fetched_at DESC")
            return [json.loads(body) for (body,) in saved.fetchall()]

    def _cache_key(self, path: str, query: dict[str, Any]) -> str:
        # The key covers the request only. API keys travel in client headers, never here.
        raw_key = json.dumps([self.provider, path, query], sort_keys=True)
        return hashlib.sha256(raw_key.encode()).hexdigest()

    def _saved(self, key: str) -> tuple[list[dict[str, Any]], float] | None:
        with self.database.connect() as db:
            row = db.execute(
                "SELECT body, fetched_at FROM provider_cache WHERE key = ?", (key,)
            ).fetchone()
        return (json.loads(row[0]), row[1]) if row else None

    def _get(
        self, path: str, query: dict[str, Any], deadline: float
    ) -> tuple[list[dict[str, Any]], float, ServiceFailure | None]:
        """Rows and when they were fetched. With a failure, they are an expired saved copy."""
        key = self._cache_key(path, query)
        with self._fetching:
            saved = self._saved(key)
            if saved and saved[1] > self.clock() - self.limits.cache_ttl_seconds:
                return *saved, None
            try:
                rows = self._refresh(path, query, deadline)
            except ServiceFailure as failure:
                oldest = self.clock() - self.limits.cache_keep_seconds
                if saved and saved[1] > oldest:
                    return *saved, failure
                raise
            now = self.clock()
            keep = max(self.limits.cache_ttl_seconds, self.limits.cache_keep_seconds)
            with self.database.connect() as db:
                db.execute("DELETE FROM provider_cache WHERE fetched_at <= ?", (now - keep,))
                db.execute(
                    "INSERT OR REPLACE INTO provider_cache VALUES (?, ?, ?)",
                    (key, json.dumps(rows), now),
                )
            return rows, now, None

    def _refresh(self, path: str, query: dict[str, Any], deadline: float) -> list[dict[str, Any]]:
        return self._unless_paused(
            lambda: self._check_rows(self._request(path, query, deadline))
        )

    def _unless_paused[T](self, send: Callable[[], T]) -> T:
        if self._paused and self.clock() < self._paused[0]:
            raise self._paused[1]
        try:
            return send()
        except ServiceFailure as failure:
            # A refused key stays refused until someone fixes it and restarts the server.
            pause = float("inf") if failure.code == "auth" else self.limits.failure_pause_seconds
            if self.limits.failure_pause_seconds:
                self._paused = (self.clock() + pause, failure)
            raise

    def _request(self, path: str, query: dict[str, Any], deadline: float) -> Any:
        failure = ServiceFailure("timeout", f"The {self.label} took too long to answer.")
        for attempt in range(self.limits.max_attempts):
            self._wait_for_slot(deadline)
            remaining = deadline - self.clock()
            if remaining <= 0:
                break
            self._spend_quota()
            wait = 0.5 * 2**attempt
            try:
                response = self.client.get(
                    path,
                    params=query,
                    timeout=min(self.limits.request_timeout_seconds, remaining),
                )
            except httpx.TransportError:
                failure = ServiceFailure("timeout", f"We couldn’t reach the {self.label}.")
            else:
                if response.status_code == 200:
                    try:
                        return response.json()
                    except ValueError:
                        raise self._unreadable() from None
                if response.status_code == 404 and self.empty_on_404:
                    return []
                logger.warning("%s answered %d", self.provider, response.status_code)
                if response.status_code == 429:
                    failure = ServiceFailure("rate_limited", f"The {self.label} is busy. Try later.")
                    wait = _retry_after(response) or wait
                elif response.status_code >= 500:
                    failure = ServiceFailure("bad_response", f"The {self.label} had a problem.")
                elif response.status_code in (401, 403):
                    raise ServiceFailure("auth", f"The {self.label} refused our credentials.")
                else:
                    raise ServiceFailure("bad_response", f"The {self.label} refused this search.")
            last = attempt + 1 == self.limits.max_attempts
            if last or wait > MAX_RETRY_WAIT_SECONDS or self.clock() + wait >= deadline:
                break
            self.sleep(wait)
        raise failure

    def _wait_for_slot(self, deadline: float) -> None:
        with self._throttle:
            now = self.clock()
            slot = max(now, self._next_slot)
            if slot >= deadline:
                raise ServiceFailure("rate_limited", f"The {self.label} is busy. Try later.")
            self._next_slot = slot + 1 / self.limits.requests_per_second
        if slot > now:
            self.sleep(slot - now)

    def _spend_quota(self) -> None:
        spend_request(self.database, self.provider, self.limits, self.label, self.clock())

    def _unreadable(self) -> ServiceFailure:
        return ServiceFailure("bad_response", f"The {self.label} sent data we couldn’t read.")

    def _check_rows(self, rows: Any) -> list[dict[str, Any]]:
        if not isinstance(rows, list) or not all(isinstance(r, dict) for r in rows):
            raise self._unreadable()
        return rows


def _retry_after(response: httpx.Response) -> float | None:
    try:
        return max(0.0, float(response.headers["Retry-After"]))
    except (KeyError, ValueError):
        return None


def spend_request(
    database: Database, provider: str, limits: RemoteLimits, label: str, now: float
) -> None:
    """Count one request, or raise if it would pass a limit. Call it before every request."""
    with database.connect() as db:
        db.execute("BEGIN IMMEDIATE")  # so two searches can't both take the last request
        db.execute(
            "DELETE FROM provider_requests WHERE requested_at <= ?",
            (now - QUOTA_WINDOW_SECONDS,),
        )
        used = db.execute(
            "SELECT COUNT(*) FROM provider_requests WHERE provider = ?", (provider,)
        ).fetchone()[0]
        if used >= limits.requests_per_month:
            raise ServiceFailure("quota", f"This month’s allowance for the {label} is used up.")
        if limits.requests_per_day is not None:
            today = db.execute(
                "SELECT COUNT(*) FROM provider_requests WHERE provider = ? "
                "AND requested_at > ?",
                (provider, now - DAY_SECONDS),
            ).fetchone()[0]
            if today >= limits.requests_per_day:
                raise ServiceFailure("quota", f"Today’s allowance for the {label} is used up.")
        db.execute("INSERT INTO provider_requests VALUES (?, ?)", (provider, now))
