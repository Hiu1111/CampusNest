// Mirrors backend/app/models/schemas.py. Change both together.

export type TravelMode = "walking" | "transit" | "driving";
export type HousingType = "private_room" | "studio" | "shared_apartment" | "entire_home";
export type HousingTypeFilter = HousingType | "any";
export type SourceKind = "demo" | "imported" | "rentcast";
export type RentPeriod = "week" | "two_weeks" | "month" | "year";
export type ExclusionReason =
  | "unavailable"
  | "area"
  | "housing_type"
  | "bedrooms"
  | "over_budget"
  | "over_commute"
  | "available_too_late";
export type Priority = "balanced" | "cost" | "commute";
/** With roommates: a bedroom each, or up to two people in one. */
export type BedroomChoice = "own" | "shared";
export type BudgetBasis = "rent_only" | "rent_and_fees" | "with_utilities";
export type ReasonCode =
  | "within_budget"
  | "within_commute"
  | "available_by_move_in"
  | "fees_unknown"
  | "utilities_unknown"
  | "commute_unknown"
  | "availability_unknown"
  | "bedrooms_unknown"
  | "rent_scope_unknown";

export interface Campus {
  id: string;
  university_name: string;
  campus_name: string;
  city: string;
  state: string;
  latitude: number;
  longitude: number;
  timezone: string;
  driving_entrance: { latitude: number; longitude: number; label: string } | null;
  /** null when the source gives none. */
  address: string | null;
  website: string | null;
  /** False where the routing service lacks local bus schedules. null where nobody has checked. */
  local_transit_data: boolean | null;
  source: string;
  checked_at: string;
}

export interface CampusSearchResponse {
  query: string;
  candidates: Campus[];
  /** How many matched. The list holds only the likeliest. */
  total: number;
}

export interface SearchPreferences {
  campus_id: string;
  /** What one person can pay. */
  max_monthly_budget_cents: number;
  roommates: number;
  bedroom: BedroomChoice;
  area: string | null;
  max_commute_minutes: number;
  travel_mode: TravelMode;
  housing_type: HousingTypeFilter;
  move_in_date: string | null;
  min_bedrooms: number | null;
  budget_basis: BudgetBasis;
  priority: Priority;
}

/** null always means "the source did not say", never zero. */
export interface Listing {
  id: string;
  provider: string;
  source_name: string;
  external_id: string | null;
  title: string;
  address_or_area: string;
  latitude: number | null;
  longitude: number | null;
  /** "area" means the middle of a neighborhood, not the building. */
  location_precision: "exact" | "area" | null;
  housing_type: HousingType;
  rent_scope: "per_person" | "whole_unit" | "unknown";
  /** Rent exactly as quoted, per rent_period. */
  rent_cents: number;
  rent_period: RentPeriod;
  monthly_rent_cents: number;
  bedrooms: number | null;
  bathrooms: number | null;
  utilities_cents: number | null;
  mandatory_monthly_fees_cents: number | null;
  one_time_fees_cents: number | null;
  available_from: string | null;
  listing_status: "listed" | "unavailable" | "unknown";
  /** When the source says it was first listed. */
  listed_on: string | null;
  /** The original listing. null when the source gives no link. */
  source_url: string | null;
  listed_by: string | null;
  contact_phone: string | null;
  /** The agent's or office's own website, not this listing. */
  contact_url: string | null;
  mls_number: string | null;
  source_checked_at: string;
  image_url: string | null;
  image_attribution: string | null;
  source_kind: SourceKind;
}

export interface Commute {
  listing_id: string;
  campus_id: string;
  mode: TravelMode;
  estimated_minutes: number | null;
  /** A transit search found that walking the whole way is quickest. */
  walk_only: boolean;
  distance_meters: number | null;
  method: "demo_fixture" | "routing_service" | "not_calculated";
  provider: string | null;
  calculated_at: string | null;
  assumption: string | null;
  status: "available" | "unavailable";
  unavailable_reason:
    | "routing_off"
    | "no_location"
    | "no_route"
    | "service_error"
    | "over_limit"
    | null;
}

export interface BudgetBreakdown {
  basis: BudgetBasis;
  /** The known monthly cost held against the budget, on the chosen basis. */
  known_recurring_cost_cents: number;
  /** Rent, mandatory fees and utilities, where known. */
  total_known_monthly_cents: number;
  /** How many people the costs above were divided between. 1 when they weren't. */
  split_between: number;
  /** The known cost before dividing: the entire home's, or the room's. */
  unsplit_cost_cents: number;
  /** There are roommates, but the source doesn't say if the rent is for a room or the home. */
  split_unclear: boolean;
  unknown_recurring_items: ("mandatory_fees" | "utilities")[];
  one_time_costs_cents: number | null;
  status: "complete" | "partial";
}

export interface ScoreBreakdown {
  affordability: number;
  commute: number;
  affordability_weight: number;
  commute_weight: number;
}

export type Highlight = "best_match" | "lowest_cost" | "shortest_commute";

export interface SearchResult {
  listing: Listing;
  commute: Commute;
  budget: BudgetBreakdown;
  /** null unless rent and commute are known. Provisional results leave unknown costs out. */
  score: number | null;
  score_breakdown: ScoreBreakdown | null;
  highlights: Highlight[];
  match_status: "match" | "provisional" | "incomplete";
  reason_codes: ReasonCode[];
  warnings: "stale_source"[];
  explanation: string;
  /** Optional AI wording. Its figures were checked; it never affects score or order. */
  ai_note: string | null;
}

export type AgentName = "campus" | "housing" | "transportation" | "budget" | "recommendation";

export interface AgentRun {
  search_id: string;
  agent: AgentName;
  status: "running" | "completed" | "partial" | "failed" | "skipped";
  started_at: string | null;
  finished_at: string | null;
  duration_ms: number | null;
  attempts: number;
  summary: string;
  counts: Record<string, number>;
  error_code: string | null;
  model_usage: { model: string; input_tokens: number; output_tokens: number } | null;
}

/** One line of a streamed search. */
export type SearchEvent =
  | { type: "agent"; run: AgentRun }
  | { type: "result"; data: SearchResponse }
  | { type: "choose_campus"; message: string; candidates: Campus[] }
  | { type: "error"; code: string; message: string };

export type AssistantTopic = "campus" | "budget" | "roommates" | "commute" | "mode" | "confirm";

/** What the student has said so far. null means they haven't. */
export interface StatedSettings {
  campus_id: string | null;
  max_monthly_budget_cents: number | null;
  /** For everyone together, until we know how many people that is. */
  group_budget_cents: number | null;
  roommates: number | null;
  bedroom: BedroomChoice | null;
  area: string | null;
  max_commute_minutes: number | null;
  travel_mode: TravelMode | null;
  housing_type: HousingTypeFilter | null;
  move_in_date: string | null;
  min_bedrooms: number | null;
  budget_basis: BudgetBasis | null;
  priority: Priority | null;
}

export interface AssistantReply {
  settings: StatedSettings;
  campus: Campus | null;
  /** Several campuses fit. The student has to choose. */
  campus_choices: Campus[];
  reply: string;
  summary: string[];
  ask: AssistantTopic | null;
  options: string[];
  action: "ask" | "confirm" | "search" | "compare" | "explain" | "none";
  sort: "cost" | "commute" | null;
  compare: number | null;
}

export interface SearchResponse {
  search_id: string;
  source_mode: SourceKind;
  campus: Campus;
  filters: SearchPreferences;
  coverage: "available" | "none" | "unknown";
  /** Non-empty means the results may be incomplete. */
  errors: { provider: string; code: string; message: string }[];
  /** Limits of the source, such as the area it covers. */
  notes: string[];
  matches: SearchResult[];
  /** Rent and commute fit, something else is unverified. Never show as confirmed. */
  provisional: SearchResult[];
  incomplete: SearchResult[];
  excluded: Partial<Record<ExclusionReason, number>>;
  duplicates_removed: number;
  searched_at: string;
  source_last_updated: string | null;
  /** When a live source was last asked. */
  source_fetched_at: string | null;
  agent_runs: AgentRun[];
}

export interface Health {
  status: "ok";
  listing_mode: SourceKind;
  /** Whether described searches are sent to an outside AI service. */
  ai_enabled: boolean;
}

export interface ImportResult {
  source_name: string;
  rows_read: number;
  stored: number;
  duplicates_skipped: number;
  outdated_skipped: number;
}

export interface ImportRowError {
  row: number;
  field: string | null;
  message: string;
}
