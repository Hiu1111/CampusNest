"""What each agent is given and what it must return. Agents see nothing else."""

from datetime import datetime

from pydantic import BaseModel

from app.models.schemas import (
    BudgetBasis,
    BudgetBreakdown,
    Campus,
    Commute,
    Listing,
    ModelUsage,
    SearchPreferences,
    SearchResponse,
    SourceError,
    SourceKind,
)


class CampusInput(BaseModel):
    campus_id: str | None
    query: str | None


class CampusOutput(BaseModel):
    campus: Campus | None
    # When no single campus is certain, the ones the user can choose from.
    candidates: list[Campus]


class HousingInput(BaseModel):
    campus: Campus


class HousingOutput(BaseModel):
    source_kind: SourceKind
    candidates: list[Listing]
    received: int
    # Rows from some other source than the active one. Never expected.
    rejected: int
    duplicates_removed: int
    errors: list[SourceError]
    notes: list[str]
    fetched_at: datetime | None


class TransportationInput(BaseModel):
    campus: Campus
    preferences: SearchPreferences
    candidates: list[Listing]


class TransportationOutput(BaseModel):
    # One for every home still in the running, by listing ID.
    commutes: dict[str, Commute]
    errors: list[SourceError]


class BudgetInput(BaseModel):
    basis: BudgetBasis
    # Everyone sharing a whole home, the student included.
    people: int = 1
    candidates: list[Listing]


class BudgetOutput(BaseModel):
    budgets: dict[str, BudgetBreakdown]


class RecommendationInput(BaseModel):
    search_id: str
    searched_at: datetime
    campus: Campus
    preferences: SearchPreferences
    housing: HousingOutput
    transportation: TransportationOutput
    budget: BudgetOutput


class RecommendationOutput(BaseModel):
    response: SearchResponse
    ai_notes: int = 0
    # Why AI wording was left out, when it is turned on.
    ai_error: str | None = None
    model_usage: ModelUsage | None = None
