import type { Campus, Listing, SearchPreferences } from "../types/api";
import { money } from "./format";

/** A search on someone else's site. Nothing from it is read, checked or shown here. */
export interface OutsideSearch {
  site: string;
  /** What it opens. */
  about: string;
  url: string;
}

const google = (words: string) => `https://www.google.com/search?${new URLSearchParams({ q: words })}`;

/** "St. Louis", "MO" as "st-louis-mo", the way housing sites name their city pages. */
export const citySlug = (city: string, state: string) =>
  `${city} ${state}`
    .normalize("NFD")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/[\s-]+/g, "-");

/**
 * Searches to open for this campus, city and budget.
 *
 * Checked on 2026-12-26. Apartments.com lets other sites link to its city pages only without
 * added filters, so that link carries no budget. Zillow's terms rule out links from sites like
 * this one, so it isn't here.
 */
export function outsideSearches(campus: Campus, p: SearchPreferences): OutsideSearch[] {
  const people = p.roommates + 1;
  const mine = money(p.max_monthly_budget_cents);
  const together = money(p.max_monthly_budget_cents * people);
  const rooms = Math.max(
    p.min_bedrooms ?? 0,
    people > 1 ? (p.bedroom === "own" ? people : Math.ceil(people / 2)) : 0,
  );
  const place = `${campus.city}, ${campus.state}`;
  const slug = citySlug(campus.city, campus.state);
  const size = rooms > 0 ? `${rooms} bedroom ` : "";
  const found: OutsideSearch[] = [
    {
      site: "Roomies",
      about: `Rooms in ${place} up to ${mine}`,
      url: `https://www.roomies.com/rooms/${slug}/search?maximum-rent=${Math.floor(p.max_monthly_budget_cents / 100)}`,
    },
    {
      site: "Apartments.com",
      about: `Apartments in ${place}. Set your budget there${people > 1 ? `, ${together} for ${people} people` : ""}`,
      url: `https://www.apartments.com/${slug}/`,
    },
    {
      site: "Google",
      about: `${rooms > 0 ? `${rooms}-bedroom apartments` : "Apartments"} near campus under ${together}`,
      url: google(`${size}apartments for rent near ${campus.university_name} ${place} under ${together.replace(",", "")}`),
    },
  ];
  if (campus.website)
    found.push({
      site: `${campus.website} pages`,
      about: "Your school’s own off-campus housing help, found with Google",
      url: google(`site:${campus.website} off-campus housing`),
    });
  return found;
}

/**
 * A web search for a home's exact address, for when the source gives no link to the listing.
 * null for fictional homes, and where we only know the neighborhood.
 */
export function addressSearch(l: Listing): string | null {
  if (l.source_kind === "demo" || l.source_url || l.location_precision !== "exact") return null;
  if (!/^\d+\S*\s+\S/.test(l.address_or_area)) return null;
  return google(`"${l.address_or_area.replaceAll('"', "")}" rent`);
}
