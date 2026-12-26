"""Finds rows that describe the same home, without merging distinct units."""

import re

from app.models.schemas import Listing

ABBREVIATIONS = {
    "street": "st", "avenue": "ave", "road": "rd", "boulevard": "blvd", "drive": "dr",
    "lane": "ln", "court": "ct", "place": "pl", "terrace": "ter", "square": "sq",
    "north": "n", "south": "s", "east": "e", "west": "w",
    "apartment": "unit", "apt": "unit", "suite": "unit", "ste": "unit",
}  # fmt: skip


def normalize_text(text: str) -> str:
    return " ".join(re.findall(r"[a-z0-9]+", text.lower()))


def normalize_address(address: str) -> str:
    """'12 Oak Street, Apt. 4B, Boston, MA 02115' -> '12 oak st unit 4b boston ma'."""
    text = re.sub(r"\b(\d{5})(-\d{4})?\s*$", "", address.lower().replace("#", " unit "))
    words = [ABBREVIATIONS.get(w, w) for w in re.findall(r"[a-z0-9]+", text)]
    return re.sub(r"\bunit unit\b", "unit", " ".join(words))


def _address_key(listing: Listing) -> tuple[object, ...] | None:
    address = normalize_address(listing.address_or_area)
    # A neighborhood is not an address, so it can't show that two rows are one home.
    if not re.match(r"\d+[a-z]? [a-z0-9]", address):
        return None
    key = (address, listing.housing_type, listing.bedrooms, listing.monthly_rent_cents)
    if " unit " in address:
        return key
    # Without a unit number, similar homes in one building look alike. Need the title too.
    return (*key, normalize_text(listing.title))


def _known_distinct(a: Listing, b: Listing) -> bool:
    """One source giving two IDs is saying these are two homes."""
    return (
        a.provider == b.provider
        and a.external_id is not None
        and b.external_id is not None
        and a.external_id != b.external_id
    )


def deduplicate(listings: list[Listing]) -> list[Listing]:
    """Keep the most recently checked copy of each home, in the original order."""
    kept: set[str] = set()
    seen_ids: set[tuple[str, str]] = set()
    seen_addresses: dict[tuple[object, ...], list[Listing]] = {}
    positions = sorted(
        range(len(listings)), key=lambda i: listings[i].source_checked_at, reverse=True
    )
    kept_positions = []
    for position in positions:
        item = listings[position]
        source_id = (item.provider, item.external_id) if item.external_id else None
        if item.id in kept or (source_id and source_id in seen_ids):
            continue
        address = _address_key(item)
        twins = seen_addresses.setdefault(address, []) if address else []
        if any(not _known_distinct(item, twin) for twin in twins):
            continue
        twins.append(item)
        kept.add(item.id)
        if source_id:
            seen_ids.add(source_id)
        kept_positions.append(position)
    return [listings[i] for i in sorted(kept_positions)]
