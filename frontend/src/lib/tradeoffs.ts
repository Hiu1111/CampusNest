import type { SearchResponse, SearchResult } from "../types/api";
import { HOUSING_LABEL, lowerFirst, money, plural, tripLabel } from "./format";

const cost = (r: SearchResult) => r.budget.known_recurring_cost_cents;
const time = (r: SearchResult) => r.commute.estimated_minutes;

const kind = (r: SearchResult) =>
  r.listing.rent_scope === "unknown"
    ? "home where the rent may be for one room"
    : r.budget.split_between > 1
      ? `whole home split ${r.budget.split_between} ways`
      : lowerFirst(HOUSING_LABEL[r.listing.housing_type]);

/** Titles repeat, so the place goes with them. */
const name = (r: SearchResult) => `${r.listing.title} in ${r.listing.address_or_area}`;
const facts = (r: SearchResult) =>
  `${money(cost(r))} a month, ${time(r) === null ? "commute unknown" : `${time(r)} min ${tripLabel(r.commute)}`}, ${kind(r)}`;

const lowest = (all: SearchResult[], value: (r: SearchResult) => number | null) =>
  all
    .filter((r) => value(r) !== null)
    .sort((a, b) => value(a)! - value(b)! || a.listing.id.localeCompare(b.listing.id))[0];

/** Cost against commute and kind of home, using only figures these homes already show. */
export function tradeoffs(homes: SearchResult[]): string[] {
  if (homes.length === 0) return [];
  if (homes.length === 1) return [`${name(homes[0]!)}: ${facts(homes[0]!)}.`];
  const cheap = lowest(homes, cost)!;
  const near = lowest(homes, time);
  const lines: string[] = [];
  if (!near || near === cheap) {
    lines.push(`${near ? "Cheapest and closest" : "Cheapest"}: ${name(cheap)}. ${facts(cheap)}.`);
  } else {
    lines.push(`Cheapest: ${name(cheap)}. ${facts(cheap)}.`);
    lines.push(`Shortest trip: ${name(near)}. ${facts(near)}.`);
    const extra = cost(near) - cost(cheap);
    const saved = time(cheap) === null ? null : time(cheap)! - time(near)!;
    if (extra > 0 && saved) lines.push(`So ${money(extra)} more a month saves ${saved} min each way.`);
  }
  const best = homes.find((r) => r.highlights.includes("best_match"));
  if (best && best !== cheap && best !== near) lines.push(`Best balance: ${name(best)}. ${facts(best)}.`);
  const kinds = new Set(homes.map((r) => r.budget.split_between > 1));
  if (kinds.size > 1)
    lines.push("Split homes need the whole group to sign for the full rent. Rooms are priced for one person.");
  const unknown = homes.filter((r) => r.budget.unknown_recurring_items.includes("mandatory_fees")).length;
  if (unknown > 0)
    lines.push(
      `Required fees are unknown for ${unknown === homes.length ? "all of them" : plural(unknown, "home", "homes")}, so those could cost more.`,
    );
  return lines;
}

/** What a finished search found, for the conversation. */
export function describeResults(data: SearchResponse): string[] {
  const scored = [...data.matches, ...data.provisional];
  const all = scored.length > 0 ? scored : data.incomplete;
  if (data.coverage === "none") return ["We have no listings near this campus."];
  if (all.length === 0) {
    const [reason] = Object.entries(data.excluded).sort((a, b) => b[1] - a[1])[0] ?? [];
    return [`Nothing fits. ${reason ? TRY[reason as keyof typeof TRY] : ""}`.trim()];
  }
  const kind = data.source_mode === "demo" ? "demo home" : "home";
  const count =
    scored.length > 0
      ? `${plural(scored.length, `${kind} fits`, `${kind}s fit`)} on rent and commute.`
      : `${plural(all.length, `${kind} might`, `${kind}s might`)} fit, but the commute or rent details are missing.`;
  return [count, ...tradeoffs(all)];
}

const TRY = {
  unavailable: "Most homes are no longer available.",
  area: "Most homes are outside that area. Say “anywhere” to look everywhere.",
  housing_type: "Most homes are another type. Say “any type” to see them.",
  bedrooms: "Most homes have too few bedrooms for your group. You could share bedrooms.",
  over_budget: "Most homes cost more than your limit.",
  over_commute: "Most homes are further than your limit.",
  available_too_late: "Most homes open up after your move-in date.",
};
