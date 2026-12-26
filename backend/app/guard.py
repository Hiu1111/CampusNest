"""Protection in front of every request: rate limits, size limits, safe headers and safe errors."""

import ipaddress
import json
import logging
import math
import threading
import time
from collections.abc import Callable

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.config import Settings

logger = logging.getLogger(__name__)

WINDOW_SECONDS = 60
MAX_BODY_BYTES = 16 * 1024
IMPORT_PATH = "/api/import/listings"  # reads its own body, with its own limit
# These do real work, and may use up a request to an outside service.
COSTLY_PATHS = {"/api/search", "/api/search/stream", "/api/preferences/describe"}
OTHER_REQUESTS_FACTOR = 5  # campus lookups run while someone types

SAFE_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
}
# The API sends data, never pages. /docs needs scripts, and is off in production.
CONTENT_POLICY = "default-src 'none'; frame-ancestors 'none'"
DOC_PATHS = {"/docs", "/redoc"}


class RateLimiter:
    """Counts requests by client in fixed one-minute windows, in this process's memory.

    Addresses are never saved and are forgotten when the window ends.
    """

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self.clock = clock
        self._lock = threading.Lock()
        self.reset()

    def reset(self) -> None:
        with self._lock:
            self._window = -1
            self._counts: dict[tuple[str, str], int] = {}

    def wait_seconds(self, client: str, kind: str, limit: int) -> int:
        """0 if this request may go ahead, otherwise how long until the next window."""
        now = self.clock()
        window = int(now // WINDOW_SECONDS)
        with self._lock:
            if window != self._window:
                self._window, self._counts = window, {}
            key = (client, kind)
            if self._counts.get(key, 0) >= limit:
                return max(1, math.ceil((window + 1) * WINDOW_SECONDS - now))
            self._counts[key] = self._counts.get(key, 0) + 1
        return 0


limiter = RateLimiter()


def client_address(scope: Scope, trusted_proxies: int) -> str:
    """Who to count a request against.

    Each proxy adds the address it saw to the end of X-Forwarded-For, and a visitor can put
    anything at the start. So only the entry added by the outermost trusted proxy is used.
    """
    address = scope["client"][0] if scope.get("client") else "unknown"
    if trusted_proxies:
        header = ",".join(Headers(scope=scope).getlist("x-forwarded-for"))
        hops = [h.strip() for h in header.split(",") if h.strip()]
        if len(hops) >= trusted_proxies:
            address = hops[-trusted_proxies]
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return address[:64]
    # One home connection usually has a whole /64 of IPv6 addresses.
    return str(ipaddress.ip_network((ip, 64), strict=False)) if ip.version == 6 else str(ip)


class Guard:
    def __init__(self, app: ASGIApp, settings: Callable[[], Settings]) -> None:
        self.app = app
        self.settings = settings

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        settings = self.settings()
        path: str = scope["path"]
        started = False

        async def guarded(message: Message) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
                headers = MutableHeaders(scope=message)
                for name, value in SAFE_HEADERS.items():
                    headers[name] = value
                if path not in DOC_PATHS:
                    headers["Content-Security-Policy"] = CONTENT_POLICY
                if path.startswith("/api/"):
                    headers.setdefault("Cache-Control", "no-store")
            await send(message)

        async def refuse(status: int, detail: str, extra: dict[str, str] | None = None) -> None:
            body = json.dumps({"detail": detail}).encode()
            headers = {
                "content-type": "application/json",
                "content-length": str(len(body)),
                **(extra or {}),
            }
            raw = [(k.lower().encode(), v.encode()) for k, v in headers.items()]
            await guarded({"type": "http.response.start", "status": status, "headers": raw})
            await guarded({"type": "http.response.body", "body": body})

        if path.startswith("/api/"):
            costly = path in COSTLY_PATHS
            limit = settings.rate_limit_per_minute * (1 if costly else OTHER_REQUESTS_FACTOR)
            wait = limiter.wait_seconds(
                client_address(scope, settings.trusted_proxies), "costly" if costly else "other", limit
            )
            if wait:
                message = f"Too many requests. Try again in {wait} seconds."
                await refuse(429, message, {"Retry-After": str(wait)})
                return

        if path != IMPORT_PATH:
            request = Headers(scope=scope)
            length = request.get("content-length", "0")
            if "transfer-encoding" in request:
                await refuse(411, "Send the request with its length.")
                return
            if not length.isdigit() or int(length) > MAX_BODY_BYTES:
                await refuse(413, "That request is too large.")
                return

        try:
            await self.app(scope, receive, guarded)
        except Exception as error:
            # The type and place only: a message could hold a student's settings or a key.
            logger.error("Unexpected %s in %s %s", type(error).__name__, scope["method"], path)
            logger.debug("Details", exc_info=error)
            if started:
                raise
            await refuse(500, "Something went wrong on our side. Try again.")
