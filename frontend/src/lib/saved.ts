import type { Campus, SearchResult, SourceKind } from "../types/api";
import { BASIS_COST, campusLabel, lowerFirst, checkedDate, housingLabel, tripLabel, unverifiedCosts } from "./format";
import { toPreferences } from "./preferences";
import { createStore } from "./storage";

/** What a home looked like when it was saved. Prices and availability may have changed since. */
export interface SavedHome {
  id: string;
  title: string;
  area: string;
  housing: string;
  campus: string;
  cost_cents: number;
  /** What cost_cents covers, naming anything unknown. */
  cost_note: string;
  monthly_rent_cents: number;
  minutes: number | null;
  trip: string;
  source_kind: SourceKind;
  source_name: string;
  source_url: string | null;
  checked: string;
  saved_at: string;
  /** The search that found it, as address settings. */
  search: string;
}

export interface RecentSearch {
  /** Address settings. Also what makes two searches the same. */
  search: string;
  campus: string;
  at: string;
}

export const MAX_SAVED = 50;
export const MAX_RECENT = 6;

const isText = (v: unknown): v is string => typeof v === "string" && v.length <= 2000;
const isCents = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const isDate = (v: unknown): v is string => isText(v) && !Number.isNaN(Date.parse(v));
const isSearch = (v: unknown): v is string => isText(v) && toPreferences(new URLSearchParams(v)) !== null;
const isWebUrl = (v: unknown) => isText(v) && /^https?:\/\//i.test(v) && URL.canParse(v);
const SOURCES: unknown[] = ["demo", "imported", "rentcast"] satisfies SourceKind[];

// Storage can be edited, damaged or left from an older version, so nothing in it is trusted.
export function readSaved(value: unknown): SavedHome | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const texts = ["id", "title", "area", "housing", "campus", "cost_note", "trip", "source_name", "checked"];
  const valid =
    texts.every((name) => isText(v[name])) &&
    isCents(v.cost_cents) &&
    isCents(v.monthly_rent_cents) &&
    (v.minutes === null || isCents(v.minutes)) &&
    SOURCES.includes(v.source_kind) &&
    (v.source_url === null || isWebUrl(v.source_url)) &&
    isDate(v.saved_at) &&
    isSearch(v.search);
  return valid ? (v as unknown as SavedHome) : null;
}

export function readRecent(value: unknown): RecentSearch | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  return isSearch(v.search) && isText(v.campus) && isDate(v.at) ? (v as unknown as RecentSearch) : null;
}

export const savedHomes = createStore("campusnest.saved.v1", MAX_SAVED, readSaved);
export const recentSearches = createStore("campusnest.recent.v1", MAX_RECENT, readRecent);

export type SaveOutcome = "saved" | "removed" | "full" | "blocked";

export function toggleSaved(result: SearchResult, campus: Campus, search: string): SaveOutcome {
  const homes = savedHomes.get();
  const { listing, budget, commute } = result;
  if (homes.some((h) => h.id === listing.id)) {
    removeSaved(listing.id);
    return "removed";
  }
  if (homes.length >= MAX_SAVED) return "full";
  const unknown = unverifiedCosts(budget);
  const home: SavedHome = {
    id: listing.id,
    title: listing.title,
    area: listing.address_or_area,
    housing: housingLabel(listing),
    campus: campusLabel(campus),
    cost_cents: budget.known_recurring_cost_cents,
    cost_note:
      (budget.split_between > 1
        ? `Your share of ${lowerFirst(BASIS_COST[budget.basis])}, split ${budget.split_between} ways`
        : BASIS_COST[budget.basis]) + (unknown ? `. ${unknown} unknown` : ""),
    monthly_rent_cents: listing.monthly_rent_cents,
    minutes: commute.estimated_minutes,
    trip: tripLabel(commute),
    source_kind: listing.source_kind,
    source_name: listing.source_name,
    source_url: listing.source_url,
    checked: checkedDate(listing),
    saved_at: new Date().toISOString(),
    search,
  };
  return savedHomes.set([home, ...homes]) ? "saved" : "blocked";
}

export const removeSaved = (id: string) =>
  savedHomes.set(savedHomes.get().filter((h) => h.id !== id));

/** Newest first. `replaces` is the search this one was adjusted from, so tweaks don't pile up. */
export function rememberSearch(search: string, campus: string, replaces: string | null) {
  const others = recentSearches.get().filter((s) => s.search !== search && s.search !== replaces);
  recentSearches.set([{ search, campus, at: new Date().toISOString() }, ...others]);
}

export const forgetSearch = (search: string) =>
  recentSearches.set(recentSearches.get().filter((s) => s.search !== search));
