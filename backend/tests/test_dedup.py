from datetime import UTC, datetime

import pytest

from app.models.schemas import Listing
from app.services.dedup import deduplicate, normalize_address


def home(id, address="12 Oak St, Apt 4, Boston, MA", provider="a", external_id=None, **extra):
    return Listing.model_validate(
        {
            "id": id,
            "provider": provider,
            "source_name": provider,
            "external_id": external_id,
            "title": "Room",
            "address_or_area": address,
            "housing_type": "private_room",
            "rent_scope": "per_person",
            "rent_cents": 100_000,
            "rent_period": "month",
            "bedrooms": 1,
            "source_checked_at": datetime(2026, 12, 1, tzinfo=UTC),
            "source_kind": "imported",
            **extra,
        }
    )


def kept(*homes):
    return [h.id for h in deduplicate(list(homes))]


def test_address_spellings_normalize_alike():
    expected = "12 oak st unit 4b boston ma"
    for text in (
        "12 Oak Street, Apt. 4B, Boston, MA 02115",
        "12 oak st #4b, Boston MA",
        "12 Oak St., Apartment 4B, Boston, MA 02115-1234",
        "12 Oak St, Apt #4B, Boston, MA",
    ):
        assert normalize_address(text) == expected


def test_same_source_id_is_a_duplicate_and_the_newest_check_wins():
    newer = datetime(2026, 12, 20, tzinfo=UTC)
    a = home("1", external_id="X", address="Fenway")
    b = home("2", external_id="X", address="Fenway", source_checked_at=newer)
    assert kept(a, b) == ["2"]


def test_same_address_from_two_sources_is_a_duplicate():
    assert kept(
        home("1", external_id="X"),
        home("2", provider="b", external_id="Y", address="12 Oak Street #4, Boston, MA 02115"),
    ) == ["1"]


@pytest.mark.parametrize(
    "other",
    [
        {"address": "12 Oak St, Apt 5, Boston, MA"},
        {"housing_type": "studio"},
        {"rent_cents": 110_000},
        {"bedrooms": None},
        {"provider": "a", "external_id": "Y"},  # same source says it is another home
    ],
)
def test_distinct_homes_at_one_address_are_kept(other):
    second = {"provider": "b", **other}
    assert kept(home("1", external_id="X"), home("2", **second)) == ["1", "2"]


def test_no_unit_number_needs_a_matching_title():
    address = "12 Oak St, Boston, MA"
    assert kept(home("1", address), home("2", address, "b", title="Attic room")) == ["1", "2"]
    assert kept(home("1", address), home("2", address, "b")) == ["1"]


def test_neighborhoods_are_never_matched_as_addresses():
    assert kept(home("1", "Fenway, Boston"), home("2", "Fenway, Boston", "b")) == ["1", "2"]
