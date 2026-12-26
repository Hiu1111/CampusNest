import { describe, expect, it } from "vitest";
import { calendarDate, localDate, money } from "../src/lib/format";
import { DEFAULT_FORM, parseBudget, toFormValues, toPreferences, toSearchParams } from "../src/lib/preferences";
import { sortResults } from "../src/lib/sort";
import type { SearchResult } from "../src/types/api";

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
