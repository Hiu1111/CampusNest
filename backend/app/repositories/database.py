"""SQLite storage. Tables are created on first use; no separate migration step."""

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

SCHEMA_VERSION = 2
SCHEMA = """
CREATE TABLE IF NOT EXISTS listings (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    campus_id TEXT,
    latitude REAL,
    longitude REAL,
    source_checked_at TEXT NOT NULL,  -- UTC, fixed-width ISO 8601, so text order is time order
    data TEXT NOT NULL                -- the normalized Listing as JSON
);
CREATE INDEX IF NOT EXISTS listings_campus ON listings (campus_id);
CREATE INDEX IF NOT EXISTS listings_location ON listings (latitude, longitude);
CREATE TABLE IF NOT EXISTS provider_cache (
    key TEXT PRIMARY KEY,
    body TEXT NOT NULL,
    fetched_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS provider_requests (
    provider TEXT NOT NULL,
    requested_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS routes (
    key TEXT PRIMARY KEY,   -- service, mode, start and end
    data TEXT NOT NULL,     -- one route as JSON; "minutes": null means no route was found
    calculated_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS provider_requests_time ON provider_requests (provider, requested_at);
"""


class Database:
    def __init__(self, path: Path) -> None:
        self.path = path

    @contextmanager
    def connect(self) -> Iterator[sqlite3.Connection]:
        """One transaction: commits on success, rolls back on error, always closes."""
        connection = sqlite3.connect(self.path, timeout=5)
        try:
            version = connection.execute("PRAGMA user_version").fetchone()[0]
            # Every statement in SCHEMA is "IF NOT EXISTS", and version 2 only added a table,
            # so running it again upgrades an older database without touching its data.
            if version < SCHEMA_VERSION:
                connection.executescript(SCHEMA)
                connection.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
            elif version != SCHEMA_VERSION:
                raise sqlite3.DatabaseError(
                    f"{self.path} uses schema {version}; this app needs {SCHEMA_VERSION}"
                )
            with connection:
                yield connection
        finally:
            connection.close()
