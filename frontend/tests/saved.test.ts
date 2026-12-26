import { expect, it, vi } from "vitest";
import { MAX_RECENT, readSaved, recentSearches, rememberSearch, type SavedHome } from "../src/lib/saved";
import { createStore } from "../src/lib/storage";

const SEARCH = "campus=nyu-tandon&budget=1800&commute=30&mode=transit&type=any";
const HOME: SavedHome = {
  id: "demo-01",
  title: "Studio",
  area: "Brooklyn",
  housing: "Studio",
  campus: "NYU, Tandon",
  cost_cents: 145_000,
  cost_note: "Rent only",
  monthly_rent_cents: 145_000,
  minutes: 11,
  trip: "walking",
  source_kind: "demo",
  source_name: "Demo",
  source_url: null,
  checked: "Dec 25, 2026",
  saved_at: "2026-12-25T00:00:00Z",
  search: SEARCH,
};

it("accepts what we store and drops anything damaged or unsafe", () => {
  expect(readSaved(HOME)).toEqual(HOME);
  expect(readSaved({ ...HOME, minutes: null, source_url: "https://example.com/a" })).not.toBeNull();
  for (const bad of [
    null,
    "text",
    {},
    { ...HOME, source_url: "javascript:alert(1)" },
    { ...HOME, source_url: "https://" },
    { ...HOME, cost_cents: "145000" },
    { ...HOME, source_kind: "other" },
    { ...HOME, saved_at: "someday" },
    { ...HOME, search: "campus=nyu-tandon" },
    { ...HOME, title: { toString: "x" } },
  ])
    expect(readSaved(bad)).toBeNull();
});

it("survives unreadable storage", () => {
  const store = createStore("t", 5, (v) => (typeof v === "number" ? v : null));
  localStorage.setItem("t", "{not json");
  expect(store.get()).toEqual([]);
  localStorage.setItem("t", '[1,"x",2]');
  expect(store.get()).toEqual([1, 2]);
  expect(store.get()).toBe(store.get()); // same array, so React doesn't loop
  localStorage.removeItem("t");
});

it("keeps items for this visit when the browser refuses to store them", () => {
  const store = createStore("t", 5, (v) => v as number);
  const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  expect(store.set([1])).toBe(false);
  expect(store.get()).toEqual([1]);
  refuse.mockRestore();
  expect(store.set([1, 2])).toBe(true);
  localStorage.removeItem("t");
});

it("keeps the newest searches once each, and a tweak replaces what it changed", () => {
  const at = (budget: number) => SEARCH.replace("1800", String(budget));
  for (let i = 0; i < MAX_RECENT + 2; i++) rememberSearch(at(1000 + i), "NYU", null);
  expect(recentSearches.get()).toHaveLength(MAX_RECENT);
  rememberSearch(at(1005), "NYU", null);
  expect(recentSearches.get().map((s) => s.search).slice(0, 2)).toEqual([at(1005), at(1007)]);
  rememberSearch(at(2000), "NYU", at(1005));
  const kept = recentSearches.get().map((s) => s.search);
  expect(kept[0]).toBe(at(2000));
  expect(kept).not.toContain(at(1005));
});
