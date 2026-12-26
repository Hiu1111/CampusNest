import type {
  BedroomChoice,
  BudgetBasis,
  HousingTypeFilter,
  Priority,
  SearchPreferences,
  StatedSettings,
  TravelMode,
} from "../types/api";

export const BUDGET_MIN = 100;
export const BUDGET_MAX = 20_000;
export const COMMUTE_MIN = 5;
export const COMMUTE_MAX = 120;
export const COMMUTE_STEP = 5;
export const MAX_BEDROOMS = 4;
export const MAX_ROOMMATES = 5;
export const MAX_AREA = 60;

export const TRAVEL_MODES: { value: TravelMode; label: string }[] = [
  { value: "walking", label: "Walking" },
  { value: "transit", label: "Public transit" },
  { value: "driving", label: "Driving" },
];

export const HOUSING_TYPES: { value: HousingTypeFilter; label: string }[] = [
  { value: "any", label: "Any type" },
  { value: "private_room", label: "Private room" },
  { value: "studio", label: "Studio" },
  { value: "shared_apartment", label: "Shared apartment" },
  { value: "entire_home", label: "Entire home" },
];

export const PRIORITIES: { value: Priority; label: string }[] = [
  { value: "balanced", label: "Both equally" },
  { value: "cost", label: "Lower cost" },
  { value: "commute", label: "Shorter commute" },
];

export const BASES: { value: BudgetBasis; label: string }[] = [
  { value: "rent_only", label: "Rent only" },
  { value: "rent_and_fees", label: "Rent and fees" },
  { value: "with_utilities", label: "Utilities too" },
];

export const ROOMMATES = Array.from({ length: MAX_ROOMMATES + 1 }, (_, n) => ({
  value: String(n),
  label: n === 0 ? "None" : String(n),
}));

export const BEDROOM_CHOICES: { value: BedroomChoice; label: string }[] = [
  { value: "own", label: "One each" },
  { value: "shared", label: "Two can share" },
];

/** Form state. Budget stays text so the user can clear and retype it. */
export interface FormValues {
  budget: string;
  roommates: string;
  bedroom: BedroomChoice;
  area: string;
  commute: number;
  mode: TravelMode;
  type: HousingTypeFilter;
  moveIn: string;
  bedrooms: string;
  basis: BudgetBasis;
  priority: Priority;
}

export const DEFAULT_FORM: FormValues = {
  budget: "1800",
  roommates: "0",
  bedroom: "own",
  area: "",
  commute: 30,
  mode: "transit",
  type: "any",
  moveIn: "",
  bedrooms: "",
  basis: "rent_and_fees",
  priority: "balanced",
};

export function parseBudget(text: string): number | null {
  const dollars = Number(text);
  return /^\d+$/.test(text) && dollars >= BUDGET_MIN && dollars <= BUDGET_MAX ? dollars : null;
}

export function isIsoDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const parsed = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(text);
}

export function toSearchParams(campusId: string, form: FormValues): URLSearchParams {
  const params = new URLSearchParams({
    campus: campusId,
    budget: form.budget,
    commute: String(form.commute),
    mode: form.mode,
    type: form.type,
  });
  if (form.moveIn) params.set("moveIn", form.moveIn);
  if (form.bedrooms) params.set("bedrooms", form.bedrooms);
  // Left out when they are the default, so links from before these existed still work.
  if (form.basis !== DEFAULT_FORM.basis) params.set("basis", form.basis);
  if (form.priority !== DEFAULT_FORM.priority) params.set("priority", form.priority);
  if (form.roommates !== DEFAULT_FORM.roommates) {
    params.set("roommates", form.roommates);
    // Without roommates there's nobody to share a bedroom with.
    if (form.bedroom !== DEFAULT_FORM.bedroom) params.set("bedroom", form.bedroom);
  }
  if (form.area.trim()) params.set("area", form.area.trim());
  return params;
}

/** Prefill for the search form. Anything missing or invalid falls back to the default. */
export function toFormValues(params: URLSearchParams): FormValues {
  const commute = Number(params.get("commute"));
  const bedrooms = Number(params.get("bedrooms"));
  const moveIn = params.get("moveIn") ?? "";
  const area = (params.get("area") ?? "").trim();
  return {
    budget: params.get("budget") ?? DEFAULT_FORM.budget,
    roommates: ROOMMATES.find((r) => r.value === params.get("roommates"))?.value ?? DEFAULT_FORM.roommates,
    bedroom: BEDROOM_CHOICES.find((b) => b.value === params.get("bedroom"))?.value ?? DEFAULT_FORM.bedroom,
    area: area.length >= 2 && area.length <= MAX_AREA ? area : "",
    commute: isCommute(commute) ? commute : DEFAULT_FORM.commute,
    mode: TRAVEL_MODES.find((m) => m.value === params.get("mode"))?.value ?? DEFAULT_FORM.mode,
    type: HOUSING_TYPES.find((t) => t.value === params.get("type"))?.value ?? DEFAULT_FORM.type,
    moveIn: isIsoDate(moveIn) ? moveIn : "",
    bedrooms: isBedrooms(bedrooms) ? String(bedrooms) : "",
    basis: BASES.find((b) => b.value === params.get("basis"))?.value ?? DEFAULT_FORM.basis,
    priority:
      PRIORITIES.find((p) => p.value === params.get("priority"))?.value ?? DEFAULT_FORM.priority,
  };
}

/** Strict parse for running a search. Returns null instead of guessing at a bad value. */
export function toPreferences(params: URLSearchParams): SearchPreferences | null {
  const campus = params.get("campus");
  const budget = parseBudget(params.get("budget") ?? "");
  const form = toFormValues(params);
  if (!campus || budget === null) return null;
  // If normalising changed anything, the link held a value we don't support.
  const normalised = toSearchParams(campus, form);
  for (const key of ["commute", "mode", "type", "moveIn", "bedrooms", "basis", "priority", "roommates", "bedroom", "area"]) {
    if (normalised.get(key) !== params.get(key)) return null;
  }
  return {
    campus_id: campus,
    max_monthly_budget_cents: budget * 100,
    roommates: Number(form.roommates),
    bedroom: form.bedroom,
    area: form.area || null,
    max_commute_minutes: form.commute,
    travel_mode: form.mode,
    housing_type: form.type,
    move_in_date: form.moveIn || null,
    min_bedrooms: form.bedrooms ? Number(form.bedrooms) : null,
    budget_basis: form.basis,
    priority: form.priority,
  };
}

/** The form with whatever the student has said filled in. The rest stays as it was. */
export function withStated(form: FormValues, s: StatedSettings): FormValues {
  return {
    budget: s.max_monthly_budget_cents === null ? form.budget : String(s.max_monthly_budget_cents / 100),
    roommates: s.roommates === null ? form.roommates : String(s.roommates),
    bedroom: s.bedroom ?? form.bedroom,
    area: s.area ?? "",
    commute: s.max_commute_minutes ?? form.commute,
    mode: s.travel_mode ?? form.mode,
    type: s.housing_type ?? form.type,
    moveIn: s.move_in_date ?? form.moveIn,
    bedrooms: s.min_bedrooms === null ? form.bedrooms : String(s.min_bedrooms),
    basis: s.budget_basis ?? form.basis,
    priority: s.priority ?? form.priority,
  };
}

export const NOTHING_STATED: StatedSettings = {
  campus_id: null,
  max_monthly_budget_cents: null,
  group_budget_cents: null,
  roommates: null,
  bedroom: null,
  area: null,
  max_commute_minutes: null,
  travel_mode: null,
  housing_type: null,
  move_in_date: null,
  min_bedrooms: null,
  budget_basis: null,
  priority: null,
};

/** A finished search as something already said, so the conversation can carry on from it. */
export const asStated = (p: SearchPreferences): StatedSettings => ({ ...p, group_budget_cents: null });

const isCommute = (n: number) =>
  n >= COMMUTE_MIN && n <= COMMUTE_MAX && n % COMMUTE_STEP === 0;
const isBedrooms = (n: number) => Number.isInteger(n) && n >= 1 && n <= MAX_BEDROOMS;
