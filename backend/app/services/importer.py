"""Turns an owner-supplied CSV or JSON file into normalized listings.

File contents are untrusted: they are validated and stored as data. URLs are checked
for shape but never fetched.
"""

import csv
import hashlib
import io
import json
import re
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Any, Literal
from urllib.parse import urlsplit

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    ValidationError,
    model_validator,
)

from app.models.schemas import (
    HousingType,
    ImportResult,
    ImportRowError,
    Listing,
    RentPeriod,
)
from app.repositories.campuses import CampusProvider
from app.repositories.listings import ListingRepository, StoredListing
from app.services.dedup import deduplicate, normalize_address, normalize_text

MAX_BYTES = 1_000_000
MAX_ROWS = 500
MAX_ERRORS = 50


class ImportRejected(Exception):
    """Nothing was stored. Carries every problem found, up to MAX_ERRORS."""

    def __init__(self, message: str, errors: list[ImportRowError] | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.errors = errors or []


def _cents(value: Any) -> Any:
    # Matching the text first keeps odd forms such as "1e999" away from the arithmetic.
    match = re.fullmatch(r"\$?(\d{1,3}(?:,\d{3})+|\d{1,9})(?:\.(\d{1,2}))?", str(value))
    if not match:
        raise ValueError("must be a dollar amount such as 1450 or 1450.50")
    dollars, cents = match[1].replace(",", ""), (match[2] or "").ljust(2, "0")
    return int(dollars) * 100 + int(cents)


def _web_url(value: str) -> str:
    parts = urlsplit(value)
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.username:
        raise ValueError("must be a full web address starting with https:// or http://")
    if re.search(r"[\s\\<>\"]", value):
        raise ValueError("contains characters that are not allowed in a web address")
    return value


def _checked_at(value: Any) -> Any:
    if not isinstance(value, str) or not re.match(r"\d{4}-\d{2}-\d{2}", value):
        raise ValueError("must be a date such as 2027-01-15 or 2027-01-15T14:30:00Z")
    parsed = datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    # A day of slack covers dates written in a time zone ahead of UTC.
    if parsed > datetime.now(UTC) + timedelta(days=1):
        raise ValueError("is in the future")
    if parsed.year < 2000:
        raise ValueError("is too long ago to be right")
    return parsed


def _plain_text(value: str) -> str:
    if any(ord(c) < 32 or ord(c) == 127 for c in value):
        raise ValueError("contains control characters")
    return value


Text = Annotated[str, Field(max_length=200), AfterValidator(_plain_text)]
Url = Annotated[str, Field(max_length=2000), AfterValidator(_web_url)]
Money = Annotated[int, BeforeValidator(_cents), Field(ge=0, le=2_000_000)]


class ImportRow(BaseModel):
    """The import file format. Documented in docs/providers.md."""

    model_config = ConfigDict(extra="forbid")

    title: Text
    address_or_area: Text
    housing_type: HousingType
    rent_usd: Annotated[int, BeforeValidator(_cents), Field(gt=0, le=10_000_000)]
    rent_period: RentPeriod
    source_url: Url
    source_checked_at: Annotated[datetime, BeforeValidator(_checked_at)]

    external_id: Text | None = None
    rent_scope: Literal["per_person", "whole_unit"] | None = None
    campus_id: str | None = None
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    location_precision: Literal["exact", "area"] | None = None
    bedrooms: int | None = Field(default=None, ge=0, le=20)
    bathrooms: float | None = Field(default=None, ge=0, le=20)
    utilities_usd: Money | None = None
    mandatory_monthly_fees_usd: Money | None = None
    one_time_fees_usd: Money | None = None
    available_from: date | None = None
    listing_status: Literal["listed", "unavailable", "unknown"] = "unknown"
    image_url: Url | None = None
    image_attribution: Text | None = None

    @model_validator(mode="after")
    def _consistent(self) -> "ImportRow":
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("latitude and longitude must be given together")
        if self.latitude is None and self.campus_id is None:
            raise ValueError("give latitude and longitude, or a campus_id")
        if self.latitude is None:
            self.location_precision = None
        elif self.location_precision is None:
            # Without a street number, the coordinates can only be a neighborhood.
            street = re.match(r"\d+[a-zA-Z]?\s", self.address_or_area)
            self.location_precision = "exact" if street else "area"
        if self.rent_scope is None:
            if self.housing_type == "shared_apartment":
                raise ValueError(
                    "rent_scope is required for shared_apartment: per_person or whole_unit"
                )
            self.rent_scope = "per_person" if self.housing_type == "private_room" else "whole_unit"
        elif self.housing_type == "private_room" and self.rent_scope == "whole_unit":
            raise ValueError("a private_room cannot have whole_unit rent")
        if self.housing_type == "studio":
            if self.bedrooms:
                raise ValueError("a studio must have 0 bedrooms")
            self.bedrooms = 0
        if self.image_url and not self.image_attribution:
            raise ValueError("image_attribution is required with image_url")
        if self.image_url and not self.image_url.startswith("https://"):
            raise ValueError("image_url must start with https://")
        return self


def _parse_csv(text: str) -> list[dict[str, Any]]:
    try:
        rows = [r for r in csv.reader(io.StringIO(text, newline=""), strict=True)]
    except csv.Error as error:
        raise ImportRejected(f"This isn't valid CSV: {error}.") from error
    if not rows:
        raise ImportRejected("The file is empty.")
    header = [h.strip() for h in rows[0]]
    if len(set(header)) != len(header):
        raise ImportRejected("Two columns have the same name.")
    unknown = [h for h in header if h not in ImportRow.model_fields]
    if unknown:
        raise ImportRejected(f"Unknown column: {unknown[0][:60] or '(blank)'}.")
    errors = [
        ImportRowError(
            row=n, field=None, message=f"has {len(r)} values but there are {len(header)} columns"
        )
        for n, r in enumerate(rows[1:], start=2)
        if r and len(r) != len(header)
    ]
    if errors:
        raise ImportRejected("Some rows don't line up with the columns.", errors[:MAX_ERRORS])
    # Blank lines become empty dicts so row numbers still match the spreadsheet.
    return [dict(zip(header, r, strict=True)) if r else {} for r in rows[1:]]


def _reject_constant(name: str) -> None:
    raise ValueError(f"{name} is not allowed")


def _parse_json(text: str) -> list[dict[str, Any]]:
    try:
        # Numbers stay as text so dollar amounts never pass through floating point.
        rows = json.loads(
            text, parse_float=str, parse_int=str, parse_constant=_reject_constant
        )
    except (ValueError, RecursionError) as error:
        raise ImportRejected("This isn't valid JSON.") from error
    if not isinstance(rows, list) or not all(isinstance(r, dict) and r for r in rows):
        raise ImportRejected("The JSON must be a list of listing objects.")
    return rows


def _clean(row: dict[str, Any]) -> dict[str, Any]:
    """Trim text and drop blanks, so an empty cell means unknown rather than zero."""
    cleaned = {k: v.strip() if isinstance(v, str) else v for k, v in row.items()}
    return {k: v for k, v in cleaned.items() if v is not None and v != ""}


def _to_listing(row: ImportRow, provider: str, source_name: str) -> Listing:
    identity = row.external_id or "|".join(
        [normalize_address(row.address_or_area), row.housing_type, normalize_text(row.title)]
    )
    kind = "id" if row.external_id else "home"
    digest = hashlib.sha256(f"{provider}|{kind}|{identity}".encode()).hexdigest()
    assert row.rent_scope is not None  # filled in by ImportRow
    return Listing(
        id=f"imported-{digest[:20]}",
        provider=provider,
        source_name=source_name,
        external_id=row.external_id,
        title=row.title,
        address_or_area=row.address_or_area,
        latitude=row.latitude,
        longitude=row.longitude,
        location_precision=row.location_precision,
        housing_type=row.housing_type,
        rent_scope=row.rent_scope,
        rent_cents=row.rent_usd,
        rent_period=row.rent_period,
        bedrooms=row.bedrooms,
        bathrooms=row.bathrooms,
        utilities_cents=row.utilities_usd,
        mandatory_monthly_fees_cents=row.mandatory_monthly_fees_usd,
        one_time_fees_cents=row.one_time_fees_usd,
        available_from=row.available_from,
        listing_status=row.listing_status,
        source_url=row.source_url,
        source_checked_at=row.source_checked_at,
        image_url=row.image_url,
        image_attribution=row.image_attribution,
        source_kind="imported",
    )


def _describe(error: ValidationError, row: int) -> list[ImportRowError]:
    return [
        ImportRowError(
            row=row,
            field=str(e["loc"][0])[:60] if e["loc"] else None,
            message=e["msg"].removeprefix("Value error, "),
        )
        for e in error.errors(include_url=False, include_input=False)
    ]


def import_listings(
    content: bytes,
    file_format: Literal["csv", "json"],
    source_name: str,
    repository: ListingRepository,
    campuses: CampusProvider,
) -> ImportResult:
    """Validate every row, then store them all. One bad row stores nothing."""
    if len(content) > MAX_BYTES:
        raise ImportRejected("The file is larger than 1 MB.")
    source_name = " ".join(source_name.split())
    slug = normalize_text(source_name).replace(" ", "-")
    if not slug:
        raise ImportRejected("Give the source a name.")
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise ImportRejected("The file isn't plain UTF-8 text.") from None
    if "\0" in text:
        raise ImportRejected("The file isn't plain UTF-8 text.")

    rows = _parse_csv(text) if file_format == "csv" else _parse_json(text)
    first_row = 2 if file_format == "csv" else 1  # CSV row 1 is the header
    numbered = [(n, _clean(r)) for n, r in enumerate(rows, start=first_row)]
    numbered = [(n, r) for n, r in numbered if r]
    if not numbered:
        raise ImportRejected("The file has no listings.")
    if len(numbered) > MAX_ROWS:
        raise ImportRejected(f"The file has more than {MAX_ROWS} listings.")

    provider = f"import:{slug}"
    errors: list[ImportRowError] = []
    listings: list[Listing] = []
    campus_ids: dict[int, str | None] = {}
    for number, raw in numbered:
        try:
            row = ImportRow.model_validate(raw)
        except ValidationError as error:
            errors.extend(_describe(error, number))
            continue
        if row.campus_id and campuses.get(row.campus_id) is None:
            errors.append(
                ImportRowError(row=number, field="campus_id", message="is not in the catalog")
            )
            continue
        listing = _to_listing(row, provider, source_name)
        listings.append(listing)
        campus_ids[id(listing)] = row.campus_id
    if errors:
        raise ImportRejected("Nothing was imported. Fix these rows first.", errors[:MAX_ERRORS])

    unique = deduplicate(listings)
    stored = repository.save([StoredListing(x, campus_ids[id(x)]) for x in unique])
    return ImportResult(
        source_name=source_name,
        rows_read=len(listings),
        stored=stored,
        duplicates_skipped=len(listings) - len(unique),
        outdated_skipped=len(unique) - stored,
    )
