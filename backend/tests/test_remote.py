import httpx
import pytest

from app.repositories.database import Database
from app.services.providers.remote import (
    QUOTA_WINDOW_SECONDS,
    RemoteClient,
    RemoteError,
    RemoteLimits,
)


class Clock:
    """Fake time: sleeping just moves it forward."""

    def __init__(self):
        self.now = 1_000_000_000.0
        self.slept = []

    def __call__(self):
        return self.now

    def sleep(self, seconds):
        self.slept.append(seconds)
        self.now += seconds


@pytest.fixture
def setup(tmp_path):
    clock = Clock()
    calls = []

    def build(handler, **limits):
        def record(request):
            calls.append(request)
            return handler(request)

        client = httpx.Client(
            transport=httpx.MockTransport(record), base_url="https://api.example"
        )
        return RemoteClient(
            "fake",
            client,
            Database(tmp_path / "remote.db"),
            RemoteLimits(**{"requests_per_month": 100, **limits}),
            clock=clock,
            sleep=clock.sleep,
        )

    return build, clock, calls


def numbered_pages(total):
    def handler(request):
        start, size = (int(request.url.params[k]) for k in ("offset", "limit"))
        return httpx.Response(200, json=[{"n": n} for n in range(total)][start : start + size])

    return handler


def test_paging_stops_at_a_short_page_and_at_the_page_limit(setup):
    build, _, calls = setup
    result = build(numbered_pages(5)).get_pages("/x", {}, 2)
    assert [r["n"] for r in result.rows] == [0, 1, 2, 3, 4]
    assert result.error is None
    calls.clear()
    assert len(build(numbered_pages(100)).get_pages("/y", {}, 2).rows) == 6
    assert len(calls) == 3


def test_cache_saves_requests_until_the_ttl_even_across_restarts(setup):
    build, clock, calls = setup
    first = build(numbered_pages(1)).get_pages("/x", {}, 2)
    clock.now += 3600
    again = build(numbered_pages(1)).get_pages("/x", {}, 2)
    assert len(calls) == 1
    assert again.fetched_at == first.fetched_at  # cached data keeps its real age
    clock.now += 24 * 3600
    build(numbered_pages(1)).get_pages("/x", {}, 2)
    assert len(calls) == 2


def test_retries_are_bounded(setup):
    build, _, calls = setup
    result = build(lambda r: httpx.Response(503)).get_pages("/x", {}, 2)
    assert len(calls) == 3
    assert result.error.code == "bad_response"
    assert result.rows == []


def test_recovers_after_a_rate_limit_and_honors_retry_after(setup):
    build, clock, calls = setup
    responses = iter([httpx.Response(429, headers={"Retry-After": "2"}), httpx.Response(200, json=[])])
    assert build(lambda r: next(responses)).get_pages("/x", {}, 2).error is None
    assert 2.0 in clock.slept


def test_long_retry_after_gives_up_at_once(setup):
    build, clock, calls = setup
    result = build(
        lambda r: httpx.Response(429, headers={"Retry-After": "600"})
    ).get_pages("/x", {}, 2)
    assert (len(calls), result.error.code, clock.slept) == (1, "rate_limited", [])


@pytest.mark.parametrize(("status", "code"), [(401, "auth"), (403, "auth"), (400, "bad_response")])
def test_client_errors_are_not_retried(setup, status, code):
    build, _, calls = setup
    result = build(lambda r: httpx.Response(status)).get_pages("/x", {}, 2)
    assert (len(calls), result.error.code) == (1, code)


def test_total_time_is_bounded(setup):
    build, clock, calls = setup

    def hang(request):
        clock.now += 4
        raise httpx.ReadTimeout("slow")

    started = clock.now
    assert build(hang).get_pages("/x", {}, 2).error.code == "timeout"
    assert clock.now - started <= 8.5
    assert len(calls) == 2


def test_later_page_failure_keeps_earlier_pages(setup):
    build, _, _ = setup

    def handler(request):
        if request.url.params["offset"] == "0":
            return httpx.Response(200, json=[{"n": 1}, {"n": 2}])
        return httpx.Response(500)

    result = build(handler).get_pages("/x", {}, 2)
    assert len(result.rows) == 2
    assert result.error is not None


def test_monthly_quota_counts_retries_and_survives_restarts(setup):
    build, clock, calls = setup
    build(lambda r: httpx.Response(500), requests_per_month=4).get_pages("/a", {}, 2)
    client = build(lambda r: httpx.Response(500), requests_per_month=4)
    assert client.get_pages("/b", {}, 2).error.code == "quota"
    assert len(calls) == 4
    clock.now += QUOTA_WINDOW_SECONDS
    assert client.get_pages("/c", {}, 2).error.code == "bad_response"


def test_requests_are_spaced_out(setup):
    build, clock, _ = setup
    build(numbered_pages(100), requests_per_second=2).get_pages("/x", {}, 1)
    assert clock.slept == [0.5, 0.5]


@pytest.mark.parametrize("body", [b"<html>", b'{"a": 1}', b"[1, 2]"])
def test_unreadable_responses_are_errors(setup, body):
    build, _, _ = setup
    result = build(lambda r: httpx.Response(200, content=body)).get_pages("/x", {}, 2)
    assert result.error.code == "bad_response"


def test_no_requests_are_made_when_the_quota_cannot_be_read(setup, tmp_path):
    build, _, calls = setup
    (tmp_path / "remote.db").write_bytes(b"this is not a database" * 100)
    assert build(numbered_pages(1)).get_pages("/x", {}, 2).error.code == "storage"
    assert calls == []


def test_daily_limit_is_never_passed_in_any_24_hours(setup):
    build, clock, calls = setup
    client = build(lambda request: httpx.Response(200, json={}), requests_per_day=2)
    client.get_json("/x", {})
    client.get_json("/x", {})
    with pytest.raises(RemoteError) as caught:
        client.get_json("/x", {})
    assert (caught.value.error.code, len(calls)) == ("quota", 2)
    clock.sleep(24 * 3600 + 1)
    client.get_json("/x", {})
    assert len(calls) == 3


def test_uncached_requests_pause_after_a_failure(setup):
    build, clock, calls = setup
    client = build(
        lambda request: httpx.Response(429), max_attempts=1, failure_pause_seconds=60
    )
    for _ in range(3):
        with pytest.raises(RemoteError) as caught:
            client.get_json("/x", {})
        assert caught.value.error.code == "rate_limited"
    assert len(calls) == 1
    clock.sleep(61)
    with pytest.raises(RemoteError):
        client.get_json("/x", {})
    assert len(calls) == 2
