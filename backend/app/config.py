import os
import re
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]
RENTCAST_FREE_REQUESTS = 50  # a month; RentCast bills every one after that


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=REPO_ROOT / ".env",
        extra="ignore",
        hide_input_in_errors=True,  # a startup error must never print the API key
    )

    # Exactly one source is active, so listings from different sources never mix.
    # Any other value stops the server at startup.
    listing_mode: Literal["demo", "imported", "rentcast"] = "demo"
    # Server only. Sent to RentCast in a header and nowhere else.
    rentcast_api_key: SecretStr = SecretStr("")
    # Can be lowered, never raised past the free plan. The gap leaves room for requests made
    # outside this app, such as in RentCast's dashboard, which we can't count.
    rentcast_monthly_limit: int = Field(default=40, ge=0, le=RENTCAST_FREE_REQUESTS)
    # SQLite only. Relative paths start at the repo root.
    database_url: str = Field(default="sqlite:///./campusnest.db", pattern=r"^sqlite:///.+")
    # "transitous" sends listing and campus coordinates to transitous.org. Read
    # docs/providers.md first: the service is for open-source, non-commercial projects.
    routing_provider: Literal["none", "transitous"] = "none"
    # An email address or website. Transitous requires one with every request.
    routing_contact: str = Field(default="", max_length=200, pattern=r"^[\x21-\x7e]*$")
    # Transitous asks projects to get in touch above 720 a day. Each search uses at most one,
    # or two if the first attempt fails.
    routing_daily_limit: int = Field(default=100, ge=0, le=500)
    # "anthropic" lets Claude word short notes on the top homes and read described searches.
    # The app is complete without it. Each use is billed by Anthropic.
    llm_provider: Literal["none", "anthropic"] = "none"
    # Server only. Empty = the Anthropic SDK looks for a sign-in on this computer.
    anthropic_api_key: SecretStr = SecretStr("")
    llm_model: str = Field(default="claude-opus-5-6", pattern=r"^claude-[a-z0-9.-]{1,60}$")
    # Requests in any 24 hours. A search uses at most one.
    llm_daily_limit: int = Field(default=50, ge=0, le=500)
    # Comma-separated list of origins allowed to call the API.
    frontend_origin: str = "http://localhost:5173"
    # "production" turns off /docs and refuses settings that are unsafe on a public server.
    app_env: Literal["development", "production"] = "development"
    # For a public demo: the server won't start if anything that could cost money or contact an
    # outside service is switched on, or if a key for one is present.
    demo_only: bool = False
    # Searches from one address in a minute. A campus network can share one address, so this
    # is generous. Spending on outside services has its own, much stricter limits.
    rate_limit_per_minute: int = Field(default=60, ge=1, le=10_000)
    # How many proxies the host puts in front of the app. 0 = ignore X-Forwarded-For, which
    # anyone can fake. Too low counts all visitors as one; too high lets them dodge the limit.
    trusted_proxies: int = Field(default=0, ge=0, le=5)

    @model_validator(mode="after")
    def _demo_stays_free(self) -> "Settings":
        if not self.demo_only:
            return self
        if self.listing_mode != "demo" or self.keeps_counts:
            raise ValueError(
                "DEMO_ONLY=true needs LISTING_MODE=demo, ROUTING_PROVIDER=none and LLM_PROVIDER=none"
            )
        if self.rentcast_api_key.get_secret_value() or self.anthropic_api_key.get_secret_value():
            raise ValueError("DEMO_ONLY=true refuses to start while an API key is set. Remove it")
        return self

    @model_validator(mode="after")
    def _origins_are_exact(self) -> "Settings":
        for origin in self.allowed_origins:
            if not re.fullmatch(r"https?://[A-Za-z0-9.-]+(:\d+)?", origin):
                raise ValueError(
                    "FRONTEND_ORIGIN must be addresses like https://example.com, without a path "
                    "or a wildcard"
                )
        return self

    @model_validator(mode="after")
    def _safe_in_production(self) -> "Settings":
        if self.app_env != "production":
            return self
        if not self.allowed_origins or not all(
            o.startswith("https://") for o in self.allowed_origins
        ):
            raise ValueError("APP_ENV=production needs FRONTEND_ORIGIN to start with https://")
        if not self.keeps_counts:
            return self
        # RentCast bills past its free allowance, and only the saved count prevents that.
        if not self.database_url.startswith("sqlite:////"):
            raise ValueError(
                "APP_ENV=production needs DATABASE_URL to be a full path on a permanent disk, "
                "like sqlite:////data/campusnest.db, because request counts are saved there"
            )
        if not os.access(self.database_path.parent, os.W_OK):
            raise ValueError("The folder in DATABASE_URL doesn't exist or can't be written to")
        return self

    @model_validator(mode="after")
    def _routing_needs_contact(self) -> "Settings":
        if self.routing_provider == "transitous" and not self.routing_contact:
            raise ValueError("ROUTING_PROVIDER=transitous needs ROUTING_CONTACT")
        return self

    @model_validator(mode="after")
    def _rentcast_needs_key(self) -> "Settings":
        key = self.rentcast_api_key.get_secret_value()
        if self.listing_mode == "rentcast" and not re.fullmatch(r"[\x21-\x7e]{16,200}", key):
            raise ValueError(
                "LISTING_MODE=rentcast needs RENTCAST_API_KEY in the .env file. It is empty or "
                "isn't a valid key"
            )
        return self

    @property
    def keeps_counts(self) -> bool:
        """Whether an outside service with a request limit is in use."""
        return (
            self.listing_mode == "rentcast"
            or self.routing_provider != "none"
            or self.llm_provider != "none"
        )

    @property
    def database_path(self) -> Path:
        return REPO_ROOT / self.database_url.removeprefix("sqlite:///")

    @property
    def rentcast_database_path(self) -> Path:
        """Kept apart so that erasing imported listings can't reset the request count."""
        return self.database_path.with_name("rentcast.db")

    @property
    def allowed_origins(self) -> list[str]:
        return [o.strip() for o in self.frontend_origin.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
