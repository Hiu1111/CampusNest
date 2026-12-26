"""API contract. Mirrored by hand in frontend/src/types/api.ts."""

from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, computed_field, model_validator

TravelMode = Literal["walking", "transit", "driving"]
Priority = Literal["balanced", "cost", "commute"]
BudgetBasis = Literal["rent_only", "rent_and_fees", "with_utilities"]
HousingType = Literal["private_room", "studio", "shared_apartment", "entire_home"]
HousingTypeFilter = Literal["private_room", "studio", "shared_apartment", "entire_home", "any"]
BedroomChoice = Literal["own", "shared"]
SourceKind = Literal["demo", "imported", "rentcast"]
RentScope = Literal["per_person", "whole_unit", "unknown"]
RentPeriod = Literal["week", "two_weeks", "month", "year"]
PERIODS_PER_YEAR: dict[RentPeriod, int] = {"week": 52, "two_weeks": 26, "month": 12, "year": 1}
ReasonCode = Literal[
    "within_budget",
    "within_commute",
    "available_by_move_in",
    "fees_unknown",
    "utilities_unknown",
    "commute_unknown",
    "availability_unknown",
    "bedrooms_unknown",
    "rent_scope_unknown",
]
ExclusionReason = Literal[
    "area",
    "unavailable",
    "housing_type",
    "bedrooms",
    "over_budget",
    "over_commute",
    "available_too_late",
]


MAX_ROOMMATES = 5


class Entrance(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    label: str


class Campus(BaseModel):
    id: str
    university_name: str
    campus_name: str
    city: str
    state: str
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    timezone: str
    # Where cars are routed to when they can't reach the campus point itself.
    driving_entrance: Entrance | None = None
    # Street address, so students can check it's where their classes are. None if not listed.
    address: str | None = None
    # The school's own web domain, such as "nyu.edu".
    website: str | None = None
    # How far from campus a live source is asked to look, in a straight line.
    listing_radius_miles: int = Field(default=5, ge=1, le=20)
    # False where the routing service lacks the local bus schedules, so a missing or slow
    # transit trip proves nothing. None where nobody has checked, which is treated the same.
    local_transit_data: bool | None = True
    source: str
    checked_at: date


class CampusSearchResponse(BaseModel):
    query: str
    # The likeliest ones. `total` says how many matched.
    candidates: list[Campus]
    total: int


class PreferenceFields(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # What one person can pay. With roommates, a whole home's costs are split before comparing.
    max_monthly_budget_cents: int = Field(default=180_000, ge=10_000, le=2_000_000)
    # People sharing the home besides the student.
    roommates: int = Field(default=0, ge=0, le=MAX_ROOMMATES)
    # With roommates: a bedroom each, or up to two people in one.
    bedroom: BedroomChoice = "own"
    # A town or neighborhood the address has to name.
    area: str | None = Field(default=None, min_length=2, max_length=60)
    max_commute_minutes: int = Field(default=30, ge=5, le=120)
    travel_mode: TravelMode = "transit"
    housing_type: HousingTypeFilter = "any"
    move_in_date: date | None = None
    min_bedrooms: int | None = Field(default=None, ge=1, le=6)
    # What the budget has to cover.
    budget_basis: BudgetBasis = "rent_and_fees"
    # How the match score weighs cost against commute.
    priority: Priority = "balanced"


class SearchPreferences(PreferenceFields):
    campus_id: str = Field(min_length=1, max_length=64)


class SearchRequest(PreferenceFields):
    """A search as the API receives it: a chosen campus, or words the Campus Agent looks up."""

    campus_id: str | None = Field(default=None, min_length=1, max_length=64)
    campus_query: str | None = Field(default=None, min_length=1, max_length=100)

    @model_validator(mode="after")
    def _one_campus(self) -> "SearchRequest":
        if (self.campus_id is None) == (self.campus_query is None):
            raise ValueError("Send either campus_id or campus_query")
        return self

    def for_campus(self, campus_id: str) -> SearchPreferences:
        fields = self.model_dump(exclude={"campus_id", "campus_query"})
        return SearchPreferences(campus_id=campus_id, **fields)


class Listing(BaseModel):
    """None always means "the source did not say", never zero."""

    id: str
    provider: str
    # Human-readable name of where the listing came from.
    source_name: str
    external_id: str | None = None
    title: str
    address_or_area: str
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    # "area" means the coordinates are the middle of a neighborhood, not the building.
    location_precision: Literal["exact", "area"] | None = None
    housing_type: HousingType
    # Whether rent covers one person's room/share or the entire home. "unknown" when the
    # source's own figures don't fit together.
    rent_scope: RentScope
    # Rent exactly as quoted. monthly_rent_cents is the comparable figure.
    rent_cents: int = Field(gt=0)
    rent_period: RentPeriod
    # Bedrooms covered by the quoted rent (0 for a studio).
    bedrooms: int | None = Field(default=None, ge=0)
    bathrooms: float | None = Field(default=None, ge=0)
    utilities_cents: int | None = Field(default=None, ge=0)
    mandatory_monthly_fees_cents: int | None = Field(default=None, ge=0)
    one_time_fees_cents: int | None = Field(default=None, ge=0)
    available_from: date | None = None
    # What the source said when it was checked. Never a promise that it is open now.
    listing_status: Literal["listed", "unavailable", "unknown"] = "unknown"
    # When the source says it was first listed.
    listed_on: date | None = None
    # The original listing. None when the source gives no link; never filled with a guess.
    source_url: str | None = None
    # Who to ask about the home. contact_url is their own website, not this listing.
    listed_by: str | None = None
    contact_phone: str | None = None
    contact_url: str | None = None
    mls_number: str | None = None
    source_checked_at: datetime
    image_url: str | None = None
    image_attribution: str | None = None
    source_kind: SourceKind

    @computed_field  # type: ignore[prop-decorator]
    @property
    def monthly_rent_cents(self) -> int:
        """Rent spread evenly over 12 months, rounded to the nearest cent."""
        return (self.rent_cents * PERIODS_PER_YEAR[self.rent_period] + 6) // 12


class Commute(BaseModel):
    listing_id: str
    campus_id: str
    mode: TravelMode
    estimated_minutes: int | None = Field(default=None, ge=0)
    # True when a transit search found that walking the whole way is quickest.
    walk_only: bool = False
    distance_meters: int | None = Field(default=None, ge=0)
    method: Literal["demo_fixture", "routing_service", "not_calculated"]
    # Name of the routing service behind the estimate.
    provider: str | None = None
    calculated_at: datetime | None = None
    # What the estimate takes for granted, in words the user can read.
    assumption: str | None = None
    status: Literal["available", "unavailable"]
    unavailable_reason: (
        Literal["routing_off", "no_location", "no_route", "service_error", "over_limit"] | None
    ) = None


class BudgetBreakdown(BaseModel):
    """One person's monthly cost. A whole home's costs are split evenly between the people in it;
    a room's rent is already one person's and is never split."""

    # The known monthly cost held against the budget, on the basis the user chose.
    basis: BudgetBasis
    known_recurring_cost_cents: int
    # Every known monthly cost: rent, mandatory fees and utilities.
    total_known_monthly_cents: int
    # How many people the costs were split between. 1 when they weren't.
    split_between: int = 1
    # Before the split, on the same basis. Always for the entire home, or for the one room.
    unsplit_cost_cents: int
    # There are roommates, but the source doesn't say if this rent is for a room or the entire
    # home. The figures above are the full rent, so a share could be lower.
    split_unclear: bool = False
    unknown_recurring_items: list[Literal["mandatory_fees", "utilities"]]
    # Never part of a monthly figure. None means unknown.
    one_time_costs_cents: int | None
    status: Literal["complete", "partial"]


class ScoreBreakdown(BaseModel):
    """score = 100 x (affordability x its weight + commute x its weight)."""

    affordability: float = Field(ge=0, le=1)
    commute: float = Field(ge=0, le=1)
    affordability_weight: float
    commute_weight: float


class SearchResult(BaseModel):
    listing: Listing
    commute: Commute
    budget: BudgetBreakdown
    # Set only when rent and commute are both known. On a provisional result the unknown
    # costs are left out of it, not guessed.
    score: float | None
    score_breakdown: ScoreBreakdown | None
    highlights: list[Literal["best_match", "lowest_cost", "shortest_commute"]]
    # "provisional": rent and commute fit, but a fee or another detail is unverified.
    match_status: Literal["match", "provisional", "incomplete"]
    reason_codes: list[ReasonCode]
    warnings: list[Literal["stale_source"]]
    explanation: str
    # Optional wording from an AI model, kept only if every figure in it checks out. It never
    # affects the score or the order.
    ai_note: str | None = None


class SourceError(BaseModel):
    """A listing or routing source that failed or returned only part of its results."""

    provider: str
    code: Literal["storage", "timeout", "rate_limited", "quota", "auth", "bad_response", "internal"]
    message: str


class ModelUsage(BaseModel):
    model: str
    input_tokens: int
    output_tokens: int


AgentName = Literal["campus", "housing", "transportation", "budget", "recommendation"]


class AgentRun(BaseModel):
    """What one agent actually did in one search. Safe to show to the user."""

    search_id: str
    agent: AgentName
    # "partial": finished, but something it depends on failed. "skipped": it had nothing to do.
    status: Literal["running", "completed", "partial", "failed", "skipped"]
    started_at: datetime | None = None
    finished_at: datetime | None = None
    duration_ms: float | None = None
    attempts: int = 0
    summary: str
    counts: dict[str, int] = {}
    error_code: str | None = None
    # Only when an AI model was called.
    model_usage: ModelUsage | None = None


class SearchResponse(BaseModel):
    search_id: str
    source_mode: SourceKind
    campus: Campus
    filters: SearchPreferences
    # "unknown" means the source failed, so we can't say whether listings exist.
    coverage: Literal["available", "none", "unknown"]
    # Non-empty means the results may be incomplete.
    errors: list[SourceError]
    # Limits of the source, such as the area it covers.
    notes: list[str]
    # Every requested filter is confirmed to pass.
    matches: list[SearchResult]
    # Rent and commute are known and fit, but something else is unverified. Scored on what is
    # known, so never to be shown as confirmed.
    provisional: list[SearchResult]
    # Nothing fails, but the commute or what the rent covers is unknown. Never scored.
    incomplete: list[SearchResult]
    # Number of listings ruled out, by the first filter each one failed.
    excluded: dict[ExclusionReason, int]
    duplicates_removed: int
    searched_at: datetime
    source_last_updated: datetime | None
    # When a live source was last asked. Saved copies keep their original time.
    source_fetched_at: datetime | None
    # One per agent, in workflow order. Empty when the search ran without the workflow.
    agent_runs: list[AgentRun] = []


class Health(BaseModel):
    status: Literal["ok"]
    listing_mode: SourceKind
    # Whether text the user writes may be sent to an outside AI service.
    ai_enabled: bool


class ListingLookup(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ids: list[Annotated[str, Field(min_length=1, max_length=100)]] = Field(max_length=50)


class ListingLookupResult(BaseModel):
    """Only the ones we still have. A missing ID means it's gone from our listings."""

    listings: list[Listing]


class DescribeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=1, max_length=500)


class DescribedPreferences(BaseModel):
    """Settings read from a sentence. None means the user didn't say, or it wasn't clear."""

    method: Literal["rules", "ai"]
    # More than one means the user has to choose.
    campuses: list[Campus]
    max_monthly_budget_cents: int | None = None
    max_commute_minutes: int | None = None
    travel_mode: TravelMode | None = None
    housing_type: HousingTypeFilter | None = None
    move_in_date: date | None = None
    min_bedrooms: int | None = None
    budget_basis: BudgetBasis | None = None
    priority: Priority | None = None
    roommates: int | None = None
    bedroom: BedroomChoice | None = None
    area: str | None = None
    # What the user should check or set themselves.
    unclear: list[str]


AssistantTopic = Literal["campus", "budget", "roommates", "commute", "mode", "confirm"]


class StatedSettings(BaseModel):
    """What a student has said so far. None means they haven't, so it can still be asked."""

    model_config = ConfigDict(extra="forbid")

    campus_id: str | None = Field(default=None, min_length=1, max_length=64)
    max_monthly_budget_cents: int | None = Field(default=None, ge=10_000, le=2_000_000)
    # A budget for everyone, held until we know how many people it covers.
    group_budget_cents: int | None = Field(default=None, ge=10_000, le=12_000_000)
    roommates: int | None = Field(default=None, ge=0, le=MAX_ROOMMATES)
    bedroom: BedroomChoice | None = None
    area: str | None = Field(default=None, min_length=2, max_length=60)
    max_commute_minutes: int | None = Field(default=None, ge=5, le=120)
    travel_mode: TravelMode | None = None
    housing_type: HousingTypeFilter | None = None
    move_in_date: date | None = None
    min_bedrooms: int | None = Field(default=None, ge=1, le=6)
    budget_basis: BudgetBasis | None = None
    priority: Priority | None = None


class AssistantRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Empty after the user picks a campus from the choices.
    text: str = Field(max_length=500)
    settings: StatedSettings = StatedSettings()
    # The question on screen, so a bare "two" can be read as its answer.
    asked: AssistantTopic | None = None
    # Whether results are already on screen.
    searched: bool = False


class AssistantReply(BaseModel):
    settings: StatedSettings
    campus: Campus | None = None
    # Several campuses fit. The user has to choose.
    campus_choices: list[Campus] = []
    reply: str
    # The settings so far, in words, to check before the first search.
    summary: list[str] = []
    ask: AssistantTopic | None = None
    # Answers the user can press instead of typing.
    options: list[str] = []
    action: Literal["ask", "confirm", "search", "compare", "explain", "none"]
    sort: Literal["cost", "commute"] | None = None
    compare: int | None = None


class ImportRowError(BaseModel):
    row: int
    field: str | None
    message: str


class ImportResult(BaseModel):
    source_name: str
    rows_read: int
    stored: int
    duplicates_skipped: int
    # Rows older than the copy already stored.
    outdated_skipped: int
