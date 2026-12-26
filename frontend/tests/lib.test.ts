import { describe, expect, it } from "vitest";
import { calendarDate, localDate, money } from "../src/lib/format";
import { addressSearch, citySlug, outsideSearches } from "../src/lib/outbound";
import { DEFAULT_FORM, parseBudget, toFormValues, toPreferences, toSearchParams } from "../src/lib/preferences";
import { sortResults } from "../src/lib/sort";
import { tradeoffs } from "../src/lib/tradeoffs";
import type { Campus, Listing, SearchPreferences, SearchResult } from "../src/types/api";

const result = (id: string, cost: number, minutes: number | null, available: string | null) =>
  ({
    score: minutes === null ? null : cost / 10,
    listing: { id, available_from: available },
    budget: { known_recurring_cost_cents: cost },
    commute: { estimated_minutes: minutes },
  }) as SearchResult;

describe("sortResults", () => {
  const rows = [
    result("b", 200, null, "2027-02-01"),
    result("a", 200, 30, null),
    result("c", 100, 10, "2027-01-01"),
  ];
  const order = (key: Parameters<typeof sortResults>[1]) => sortResults(rows, key).map((r) => r.listing.id);

  it("breaks ties by ID", () => {
    expect(order("cost-asc")).toEqual(["c", "a", "b"]);
    expect(order("cost-desc")).toEqual(["a", "b", "c"]);
  });
  it("puts the highest match score first and unscored homes last", () => {
    expect(order("match")).toEqual(["a", "c", "b"]);
  });
  it("orders unscored homes by cost, then ID", () => {
    const unscored = [result("z", 300, null, null), result("y", 100, null, null), result("x", 300, null, null)];
    expect(sortResults(unscored, "match").map((r) => r.listing.id)).toEqual(["y", "x", "z"]);
  });
  it("puts unknown values last", () => {
    expect(order("commute")).toEqual(["c", "a", "b"]);
    expect(order("available")).toEqual(["c", "b", "a"]);
  });
});

describe("search settings in the URL", () => {
  it("round-trips a full form", () => {
    const form = { ...DEFAULT_FORM, budget: "1500", moveIn: "2027-01-15", bedrooms: "2", basis: "with_utilities", priority: "cost" } as const;
    const params = toSearchParams("nyu-tandon", form);
    expect(toFormValues(params)).toEqual(form);
    expect(toPreferences(params)).toMatchObject({
      campus_id: "nyu-tandon",
      max_monthly_budget_cents: 150_000,
      move_in_date: "2027-01-15",
      min_bedrooms: 2,
      budget_basis: "with_utilities",
      priority: "cost",
    });
  });

  it("keeps roommates, shared bedrooms and the area", () => {
    const form = { ...DEFAULT_FORM, roommates: "3", bedroom: "shared", area: "Jersey City" } as const;
    const params = toSearchParams("nyu-tandon", form);
    expect(toFormValues(params)).toEqual(form);
    expect(toPreferences(params)).toMatchObject({ roommates: 3, bedroom: "shared", area: "Jersey City" });
    // Alone, there's nobody to share a bedroom with.
    expect(String(toSearchParams("nyu-tandon", { ...form, roommates: "0" }))).not.toContain("bedroom");
  });

  it("still accepts links made before cost basis and priority existed", () => {
    const old = "campus=nyu-tandon&budget=1800&commute=30&mode=transit&type=any";
    expect(toPreferences(new URLSearchParams(old))).toMatchObject({
      budget_basis: "rent_and_fees",
      priority: "balanced",
    });
  });

  it.each([
    ["campus", ""],
    ["budget", "lots"],
    ["commute", "33"],
    ["mode", "teleport"],
    ["type", "castle"],
    ["moveIn", "2027-02-30"],
    ["bedrooms", "99"],
    ["roommates", "9"],
    ["area", "x"],
    ["basis", "everything"],
    ["priority", "vibes"],
  ])("refuses to search with a bad %s rather than guessing", (key, value) => {
    const params = toSearchParams("nyu-tandon", DEFAULT_FORM);
    params.set(key, value);
    expect(toPreferences(params)).toBeNull();
  });
});

it("validates budgets", () => {
  expect(parseBudget("100")).toBe(100);
  expect(parseBudget("20000")).toBe(20_000);
  for (const bad of ["", "99", "20001", "-500", "12.5", "1e3"]) expect(parseBudget(bad)).toBeNull();
});

it("formats money and dates without rounding or time zone shifts", () => {
  expect(money(180_000)).toBe("$1,800");
  expect(money(180_050)).toBe("$1,800.50");
  expect(calendarDate("2027-01-01")).toBe("Jan 1, 2027");
});

it("dates an exact time by the user's own calendar", () => {
  const before = process.env.TZ;
  process.env.TZ = "America/New_York";
  try {
    expect(localDate("2026-12-26T01:07:00Z")).toBe("Dec 25, 2026");
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

describe("outside searches", () => {
  const campus = { university_name: "University of Connecticut", city: "Storrs", state: "CT", website: "uconn.edu" } as Campus;
  const prefs = { max_monthly_budget_cents: 150_000, roommates: 2, bedroom: "own", min_bedrooms: null } as SearchPreferences;
  const urls = (p = prefs, c = campus) => outsideSearches(c, p).map((s) => s.url);

  it("uses one person's budget for rooms and the group's for whole homes", () => {
    const [roomies, apartments, google, school] = urls();
    expect(roomies).toBe("https://www.roomies.com/rooms/storrs-ct/search?maximum-rent=1500");
    // Apartments.com allows links to its own pages only without added filters.
    expect(apartments).toBe("https://www.apartments.com/storrs-ct/");
    expect(new URL(google!).searchParams.get("q")).toBe(
      "3 bedroom apartments for rent near University of Connecticut Storrs, CT under $4500",
    );
    expect(new URL(school!).searchParams.get("q")).toBe("site:uconn.edu off-campus housing");
  });

  it("never links to Zillow, whose terms don't allow it here", () => {
    expect(urls().join()).not.toMatch(/zillow|trulia|hotpads|streeteasy/i);
  });

  it("copes with a school without a website and awkward city names", () => {
    expect(urls(prefs, { ...campus, website: null })).toHaveLength(3);
    expect(citySlug("St. Louis", "MO")).toBe("st-louis-mo");
    expect(citySlug("Mayagüez", "PR")).toBe("mayaguez-pr");
    expect(citySlug("Winston-Salem", "NC")).toBe("winston-salem-nc");
  });
});

describe("address search", () => {
  const home = {
    source_kind: "rentcast",
    source_url: null,
    location_precision: "exact",
    address_or_area: "12 Oak St, Apt 4, Boston, MA 02115",
  } as Listing;

  it("quotes the exact address", () => {
    expect(new URL(addressSearch(home)!).searchParams.get("q")).toBe('"12 Oak St, Apt 4, Boston, MA 02115" rent');
  });

  it.each([
    ["a fictional home", { source_kind: "demo" }],
    ["a home with its own link", { source_url: "https://example.com/1" }],
    ["a neighborhood", { address_or_area: "Fort Greene, Brooklyn, NY" }],
    ["an approximate place", { location_precision: "area" }],
  ] as [string, Partial<Listing>][])("isn't offered for %s", (_, change) => {
    expect(addressSearch({ ...home, ...change })).toBeNull();
  });
});

describe("tradeoffs", () => {
  const home = (title: string, cents: number, minutes: number | null, split = 1) =>
    ({
      listing: { id: title, title, address_or_area: "Brooklyn, NY", rent_scope: split > 1 ? "whole_unit" : "per_person", housing_type: "private_room" },
      budget: { known_recurring_cost_cents: cents, split_between: split, unknown_recurring_items: [] },
      commute: { estimated_minutes: minutes, mode: "transit", walk_only: false },
      highlights: [],
    }) as unknown as SearchResult;

  it("uses only figures the homes show", () => {
    expect(tradeoffs([home("A", 120_000, 30), home("B", 150_000, 10, 3)])).toEqual([
      "Cheapest: A in Brooklyn, NY. $1,200 a month, 30 min by public transit, private room.",
      "Shortest trip: B in Brooklyn, NY. $1,500 a month, 10 min by public transit, whole home split 3 ways.",
      "So $300 more a month saves 20 min each way.",
      "Split homes need the whole group to sign for the full rent. Rooms are priced for one person.",
    ]);
  });

  it("claims no closest home when no trip is known", () => {
    expect(tradeoffs([home("A", 120_000, null), home("B", 150_000, null)])[0]).toMatch(/^Cheapest: A.*commute unknown/);
    expect(tradeoffs([])).toEqual([]);
  });
});
