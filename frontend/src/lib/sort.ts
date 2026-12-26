import type { SearchResult } from "../types/api";

export const SORTS = [
  { value: "match", label: "Best match" },
  { value: "cost-asc", label: "Monthly cost: low to high" },
  { value: "cost-desc", label: "Monthly cost: high to low" },
  { value: "commute", label: "Shortest commute" },
  { value: "available", label: "Available soonest" },
] as const;
export type SortKey = (typeof SORTS)[number]["value"];

const cost = (r: SearchResult) => r.budget.known_recurring_cost_cents;
const available = (r: SearchResult) =>
  r.listing.available_from ? Date.parse(r.listing.available_from) : null;

/** Unknown values always go last. Ties break on listing ID so order is stable. */
export function sortResults(results: SearchResult[], key: SortKey): SearchResult[] {
  const value: (r: SearchResult) => number | null = {
    match: (r: SearchResult) => (r.score === null ? null : -r.score),
    "cost-asc": cost,
    "cost-desc": (r: SearchResult) => -cost(r),
    commute: (r: SearchResult) => r.commute.estimated_minutes,
    available,
  }[key];
  return [...results].sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    if (x === null || y === null) {
      if (x !== y) return x === null ? 1 : -1;
    } else if (x !== y) {
      return x - y;
    }
    // Unscored homes have nothing to rank by, so put the cheapest first.
    if (key === "match" && x === null && cost(a) !== cost(b)) return cost(a) - cost(b);
    return a.listing.id.localeCompare(b.listing.id);
  });
}
