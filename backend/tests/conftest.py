import os

# Set before the app is imported: importing it reads the settings, and .env may be live.
os.environ.update(LISTING_MODE="demo", RENTCAST_API_KEY="", ROUTING_PROVIDER="none")
os.environ.update(LLM_PROVIDER="none", ANTHROPIC_API_KEY="")

import httpx
import httpx2
import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.guard import limiter
from app.main import app


@pytest.fixture(autouse=True)
def settings(monkeypatch, tmp_path):
    """Tests never touch the developer's .env mode or database."""
    monkeypatch.setenv("LISTING_MODE", "demo")
    monkeypatch.setenv("RENTCAST_API_KEY", "")
    monkeypatch.setenv("ROUTING_PROVIDER", "none")
    monkeypatch.setenv("LLM_PROVIDER", "none")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "")
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path}/test.db")

    def no_network(*args, **kwargs):
        raise AssertionError("A test tried to use the network")

    # Real requests can cost money. Tests that need a server supply a simulated one.
    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", no_network)
    monkeypatch.setattr(httpx2.HTTPTransport, "handle_request", no_network)
    get_settings.cache_clear()
    limiter.reset()
    yield
    get_settings.cache_clear()


@pytest.fixture
def imported(monkeypatch):
    """A local client talking to the app in imported mode."""
    monkeypatch.setenv("LISTING_MODE", "imported")
    get_settings.cache_clear()
    return TestClient(app, base_url="http://localhost", client=("127.0.0.1", 50000))
