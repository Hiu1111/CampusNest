import type { BudgetBasis, BudgetBreakdown, Campus, Commute, Highlight, HousingType, Listing, RentPeriod, TravelMode } from "../types/api";

export function money(cents: number): string {
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  });
}

/** Formats YYYY-MM-DD without shifting it across time zones. */
export function calendarDate(iso: string): string {
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** The user's own calendar day for an exact time, so an evening fetch isn't dated tomorrow. */
export const localDate = (iso: string) => calendarDate(todayIso(new Date(iso)));

/** Imported and demo sources give a day only. RentCast gives an exact time. */
export const checkedDate = (l: Listing) =>
  l.source_kind === "rentcast" ? localDate(l.source_checked_at) : calendarDate(l.source_checked_at);

export function todayIso(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The federal list names schools, not campuses, so for those the school's name is enough. */
export const campusLabel = (c: Campus) =>
  c.id.startsWith("ipeds-") ? c.university_name : `${c.university_name}, ${c.campus_name}`;

export const HOUSING_LABEL: Record<HousingType, string> = {
  private_room: "Private room",
  studio: "Studio",
  shared_apartment: "Shared apartment",
  entire_home: "Entire home",
};

// "Entire home" would be a claim when the rent may be for one room.
export const housingLabel = (l: Listing) =>
  l.rent_scope === "unknown" ? "Entire home or one room" : HOUSING_LABEL[l.housing_type];

export const RENT_COVERS: Record<Listing["rent_scope"], string> = {
  per_person: "one person",
  whole_unit: "the entire home",
  unknown: "the entire home or one room",
};

export const BASIS_COST: Record<BudgetBasis, string> = {
  rent_only: "Rent only",
  rent_and_fees: "Rent plus required fees",
  with_utilities: "Rent, required fees and utilities",
};

/** "Your share of rent plus required fees" when a whole home is split. */
export function costLabel(l: Listing, b: BudgetBreakdown): string {
  if (b.split_between > 1) return `Your share of ${lowerFirst(BASIS_COST[b.basis])}`;
  return `${BASIS_COST[b.basis]}, for ${RENT_COVERS[l.rent_scope]}`;
}

/** The home's own price beside a share of it. Empty when nothing was split. */
export const splitNote = (b: BudgetBreakdown) =>
  b.split_between > 1 ? `Whole home ${money(b.unsplit_cost_cents)}, split ${b.split_between} ways` : "";

export const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** Costs the source didn't state, such as "Fees and utilities". Empty when all are known. */
export function unverifiedCosts({ unknown_recurring_items: items }: BudgetBreakdown): string {
  if (items.length === 2) return "Fees and utilities";
  return items[0] === "utilities" ? "Utilities" : items[0] ? "Fees" : "";
}

export const MODE_LABEL: Record<TravelMode, string> = {
  walking: "walking",
  transit: "by public transit",
  driving: "driving",
};

/** How the trip is really made: a transit search can end in a walk. */
export const tripLabel = (c: Commute) => MODE_LABEL[c.walk_only ? "walking" : c.mode];

export const HIGHLIGHT_LABEL: Record<Highlight, string> = {
  best_match: "Best match",
  lowest_cost: "Lowest cost",
  shortest_commute: "Shortest commute",
};

export function miles(meters: number): string {
  return `${(meters / 1609.344).toFixed(1)} mi`;
}

/** Why a commute is missing, or what an estimate is based on. */
export function commuteNote(commute: Commute): string {
  if (commute.method === "demo_fixture")
    return commute.estimated_minutes === null
      ? `No demo time ${MODE_LABEL[commute.mode]}`
      : "Made-up demo time, one way";
  if (commute.estimated_minutes !== null)
    return [
      `Estimate from ${commute.provider}`,
      commute.distance_meters !== null && miles(commute.distance_meters),
      commute.assumption,
    ]
      .filter(Boolean)
      .join(". ");
  switch (commute.unavailable_reason) {
    case "no_location":
      return "The source gave no exact location";
    case "no_route":
      return `${commute.provider} found no ${commute.mode === "transit" ? "trip we can rely on. It may not have every local bus" : `route within ${commute.mode === "driving" ? "1 hour" : "2 hours"}`}`;
    case "service_error":
      return "The travel time service didn’t answer";
    case "over_limit":
      return "Not checked. We look up the 20 most promising addresses in each search";
    default:
      return "Travel times aren’t turned on for this site";
  }
}

export function phone(digits: string): string {
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

/** Utilities in a few words. null means the source didn't say. */
export function utilitiesNote(cents: number | null): string {
  if (cents === null) return "Utilities not stated";
  return cents === 0 ? "Utilities included" : `Utilities ${money(cents)}`;
}

export const PERIOD_LABEL: Record<RentPeriod, string> = {
  week: "week",
  two_weeks: "2 weeks",
  month: "month",
  year: "year",
};

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
