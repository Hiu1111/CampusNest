"""Rate limits, size limits, headers, safe errors and production settings."""

import gzip
import json
import socket

import pytest
from fastapi.testclient import TestClient

import app.api.routes as routes
from app.config import Settings, get_settings
from app.guard import RateLimiter, client_address
from app.main import app

client = TestClient(app)
ORIGIN = "http://localhost:5173"


@pytest.fixture
def limit(monkeypatch):
    def set_limit(per_minute, proxies=0):
        monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", str(per_minute))
        monkeypatch.setenv("TRUSTED_PROXIES", str(proxies))
        get_settings.cache_clear()

    return set_limit


def search(**headers):
    return client.post("/api/search", json={"campus_id": "nyu-tandon"}, headers=headers)


def test_searches_are_limited_and_the_page_can_read_why(limit):
    limit(2)
    assert [search().status_code for _ in range(2)] == [200, 200]
    refused = search(Origin=ORIGIN)
    assert refused.status_code == 429
    assert 1 <= int(refused.headers["retry-after"]) <= 60
    assert "Too many requests" in refused.json()["detail"]
    assert refused.headers["access-control-allow-origin"] == ORIGIN
    assert "retry-after" in refused.headers["access-control-expose-headers"].lower()
    # The stream and descriptions share the allowance; lookups and health don't.
    assert client.post("/api/search/stream", json={"campus_id": "x"}).status_code == 429
    assert client.post("/api/preferences/describe", json={"text": "x"}).status_code == 429
    assert client.get("/api/campuses").status_code == 200
    assert client.get("/health").status_code == 200


def test_the_limit_ends_with_the_minute():
    now = [100.0]
    limiter = RateLimiter(lambda: now[0])
    assert [limiter.wait_seconds("a", "costly", 1) for _ in range(2)] == [0, 20]
    assert limiter.wait_seconds("b", "costly", 1) == 0
    now[0] = 120.0
    assert limiter.wait_seconds("a", "costly", 1) == 0
    assert len(limiter._counts) == 1  # the old window's addresses are gone


def scope(peer, *forwarded):
    return {
        "type": "http",
        "client": (peer, 1),
        "headers": [(b"x-forwarded-for", f.encode()) for f in forwarded],
    }


@pytest.mark.parametrize(
    ("forwarded", "proxies", "expected"),
    [
        (["1.1.1.1"], 0, "9.9.9.9"),  # not trusted unless configured
        (["1.1.1.1, 2.2.2.2"], 1, "2.2.2.2"),  # a made-up first entry is ignored
        (["1.1.1.1", "2.2.2.2"], 1, "2.2.2.2"),
        (["1.1.1.1, 2.2.2.2, 3.3.3.3"], 2, "2.2.2.2"),
        ([], 1, "9.9.9.9"),
        (["2001:db8:1:2:3::4"], 1, "2001:db8:1:2::/64"),
    ],
)
def test_visitors_cannot_choose_their_address(forwarded, proxies, expected):
    assert client_address(scope("9.9.9.9", *forwarded), proxies) == expected


def test_faked_addresses_do_not_avoid_the_limit(limit):
    limit(1, proxies=1)
    assert search(**{"X-Forwarded-For": "1.1.1.1, 5.5.5.5"}).status_code == 200
    assert search(**{"X-Forwarded-For": "8.8.8.8, 5.5.5.5"}).status_code == 429
    assert search(**{"X-Forwarded-For": "6.6.6.6"}).status_code == 200


def test_large_or_unmeasured_requests_are_refused():
    big = client.post("/api/search", json={"campus_id": "x" * 20_000})
    assert big.status_code == 413
    streamed = client.post("/api/search", content=iter([b"{}"]))
    assert streamed.status_code == 411


def test_safe_headers():
    for response in (client.get("/health"), search(), client.get("/nope")):
        assert response.headers["x-content-type-options"] == "nosniff"
        assert response.headers["x-frame-options"] == "DENY"
        assert "default-src 'none'" in response.headers["content-security-policy"]
    assert search().headers["cache-control"] == "no-store"


def test_an_unexpected_error_is_readable_but_reveals_nothing(monkeypatch, caplog):
    def crash(*_):
        raise RuntimeError("secret detail")

    monkeypatch.setattr(routes, "run_agent_search", crash)
    response = search(Origin=ORIGIN)
    assert response.status_code == 500
    assert response.json() == {"detail": "Something went wrong on our side. Try again."}
    assert response.headers["access-control-allow-origin"] == ORIGIN
    assert "Unexpected RuntimeError" in caplog.text
    assert "secret detail" not in response.text


def test_the_stream_is_compressed_line_by_line():
    with client.stream(
        "POST",
        "/api/search/stream",
        json={"campus_id": "nyu-tandon"},
        headers={"Accept-Encoding": "gzip"},
    ) as response:
        assert response.headers["content-encoding"] == "gzip"
        raw = b"".join(response.iter_raw())
    assert json.loads(gzip.decompress(raw).splitlines()[-1])["type"] == "result"
    plain = client.post(
        "/api/search/stream",
        json={"campus_id": "nyu-tandon"},
        headers={"Accept-Encoding": "identity"},
    )
    assert "content-encoding" not in plain.headers
    # Each line can be read as soon as it arrives.
    pieces = list(routes._gzip_lines(iter([b"one\n", b"two\n"])))
    import zlib

    assert zlib.decompressobj(31).decompress(pieces[0]) == b"one\n"


def test_lookup_returns_only_what_we_still_have():
    body = {"ids": ["demo-01", "demo-02", "gone"]}
    found = client.post("/api/listings/lookup", json=body).json()["listings"]
    assert sorted(x["id"] for x in found) == ["demo-01", "demo-02"]
    assert client.post("/api/listings/lookup", json={"ids": ["x"] * 51}).status_code == 422
    assert client.get("/api/listings/demo-01").json()["id"] == "demo-01"
    assert client.get("/api/listings/gone").status_code == 404


def test_only_exact_origins(monkeypatch):
    for bad in ("*", "https://*.example.com", "https://example.com/", "example.com"):
        with pytest.raises(ValueError, match="FRONTEND_ORIGIN"):
            Settings(_env_file=None, frontend_origin=bad)


KEY = "k" * 32
SITE = {"_env_file": None, "app_env": "production", "frontend_origin": "https://nest.example"}


def test_production_refuses_unsafe_settings(tmp_path):
    assert Settings(**SITE).app_env == "production"  # demo needs no disk
    with pytest.raises(ValueError, match="https://"):
        Settings(**{**SITE, "frontend_origin": "http://nest.example"})
    live = {**SITE, "listing_mode": "rentcast", "rentcast_api_key": KEY}
    with pytest.raises(ValueError, match="permanent disk") as error:
        Settings(**live, database_url="sqlite:///./campusnest.db")
    assert KEY not in str(error.value)
    with pytest.raises(ValueError, match="can't be written"):
        Settings(**live, database_url=f"sqlite:///{tmp_path}/missing/x.db")
    settings = Settings(**live, database_url=f"sqlite:///{tmp_path}/x.db")
    assert settings.rentcast_database_path == tmp_path / "rentcast.db"


def test_importing_is_off_in_production(monkeypatch, imported):
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("FRONTEND_ORIGIN", "https://nest.example")
    get_settings.cache_clear()
    url = "/api/import/listings?source_name=x&permission_confirmed=true"
    response = imported.post(url, content="[]", headers={"Content-Type": "application/json"})
    assert response.status_code == 403


@pytest.mark.parametrize(
    "extra",
    [
        {"listing_mode": "imported"},
        {"listing_mode": "rentcast", "rentcast_api_key": "k" * 20},
        {"rentcast_api_key": "k" * 20},
        {"anthropic_api_key": "k" * 20},
        {"llm_provider": "anthropic"},
        {"routing_provider": "transitous", "routing_contact": "https://nest.example"},
    ],
)
def test_a_demo_only_server_refuses_anything_that_could_cost_money(extra):
    assert Settings(**SITE, demo_only=True).demo_only
    with pytest.raises(ValueError, match="DEMO_ONLY"):
        Settings(**SITE, demo_only=True, database_url="sqlite:////tmp/campusnest.db", **extra)


def test_production_needs_a_site_address():
    with pytest.raises(ValueError, match="FRONTEND_ORIGIN"):
        Settings(_env_file=None, app_env="production", frontend_origin="")


def test_the_demo_never_opens_an_outside_connection(monkeypatch):
    opened = []
    monkeypatch.setattr(socket.socket, "connect", lambda _, to: opened.append(to))
    monkeypatch.setattr(socket.socket, "connect_ex", lambda _, to: opened.append(to))
    monkeypatch.setattr(socket, "getaddrinfo", lambda host, *_, **__: opened.append(host))
    client = TestClient(app)
    campuses = client.get("/api/campuses", params={"q": "u"}).json()["candidates"]
    assert campuses
    for campus in campuses:
        body = {"campus_id": campus["id"]}
        assert client.post("/api/search", json=body).status_code == 200
        assert client.post("/api/search/stream", json=body).status_code == 200
    assert client.post("/api/preferences/describe", json={"text": "studio near NYU"}).is_success
    assert client.post("/api/listings/lookup", json={"ids": ["demo-1"]}).is_success
    assert opened == []
