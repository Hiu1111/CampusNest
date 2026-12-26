import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { CAMPUSES, HERO } from "../src/lib/campuses";
import { commuteNote } from "../src/lib/format";
import { conversation } from "../src/lib/conversation";
import { NOTHING_STATED } from "../src/lib/preferences";
import catalog from "../../backend/app/fixtures/campuses.json";
import type {
  AgentName,
  AgentRun,
  AssistantReply,
  Campus,
  Listing,
  SearchResponse,
  SearchResult,
  SourceKind,
} from "../src/types/api";

const campus = (id: string, campus_name: string, city: string): Campus => ({
  id,
  campus_name,
  city,
  university_name: "New York University",
  state: "NY",
  latitude: 40.7,
  longitude: -73.9,
  timezone: "America/New_York",
  driving_entrance: null,
  address: null,
  website: "nyu.edu",
  local_transit_data: true,
  source: "test",
  checked_at: "2026-12-25",
});
const TANDON = campus("nyu-tandon", "Tandon School of Engineering", "Brooklyn");
const SQUARE = campus("nyu-washington-square", "Washington Square", "New York");

const response = (overrides: Partial<SearchResponse> = {}): SearchResponse => ({
  search_id: "s1",
  source_mode: "demo",
  campus: TANDON,
  filters: {
    campus_id: TANDON.id,
    max_monthly_budget_cents: 180_000,
    roommates: 0,
    bedroom: "own",
    area: null,
    max_commute_minutes: 30,
    travel_mode: "transit",
    housing_type: "any",
    move_in_date: null,
    min_bedrooms: null,
    budget_basis: "rent_and_fees",
    priority: "balanced",
  },
  coverage: "available",
  errors: [],
  matches: [],
  provisional: [],
  incomplete: [
    {
      listing: {
        id: "demo-07",
        provider: "campusnest-demo",
        source_name: "CampusNest demo data",
        external_id: "DEMO-07",
        title: "Mystery share",
        address_or_area: "Crown Heights, Brooklyn, NY",
        latitude: null,
        longitude: null,
        location_precision: null,
        housing_type: "shared_apartment",
        rent_scope: "per_person",
        rent_cents: 132_500,
        rent_period: "month",
        monthly_rent_cents: 132_500,
        bedrooms: 1,
        bathrooms: null,
        utilities_cents: null,
        mandatory_monthly_fees_cents: null,
        one_time_fees_cents: null,
        available_from: null,
        listing_status: "unknown",
        listed_on: null,
        listed_by: null,
        contact_phone: null,
        contact_url: null,
        mls_number: null,
        source_url: null,
        source_checked_at: "2026-12-25T00:00:00Z",
        image_url: null,
        image_attribution: null,
        source_kind: "demo",
      },
      commute: {
        listing_id: "demo-07",
        campus_id: TANDON.id,
        mode: "transit",
        estimated_minutes: null,
        walk_only: false,
        distance_meters: null,
        method: "demo_fixture",
        provider: null,
        calculated_at: null,
        assumption: null,
        status: "unavailable",
        unavailable_reason: "no_route",
      },
      budget: {
        basis: "rent_and_fees",
        known_recurring_cost_cents: 132_500,
        total_known_monthly_cents: 132_500,
        split_between: 1,
        unsplit_cost_cents: 132_500,
        split_unclear: false,
        unknown_recurring_items: ["mandatory_fees", "utilities"],
        one_time_costs_cents: null,
        status: "partial",
      },
      score: null,
      score_breakdown: null,
      highlights: [],
      match_status: "incomplete",
      reason_codes: ["fees_unknown", "commute_unknown"],
      warnings: [],
      explanation: "The source does not say everything.",
      ai_note: null,
    },
  ],
  excluded: { over_budget: 3 },
  duplicates_removed: 0,
  searched_at: "2026-12-25T00:00:00Z",
  notes: [],
  source_fetched_at: null,
  source_last_updated: "2026-12-25T00:00:00Z",
  agent_runs: [],
  ...overrides,
});

const lines = (...events: unknown[]) =>
  new Response(events.map((e) => JSON.stringify(e) + "\n").join(""), {
    headers: { "content-type": "application/x-ndjson" },
  });

function mockApi(
  search: () => Response | Promise<Response> = () => Response.json(response()),
  mode: SourceKind = "demo",
) {
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url.endsWith("/health")) return Response.json({ status: "ok", listing_mode: mode, ai_enabled: false });
    if (url.includes("/api/campuses/")) return Response.json(TANDON);
    if (url.includes("/api/campuses")) return Response.json({ query: "", candidates: [TANDON, SQUARE], total: 2 });
    const answer = await search();
    // A successful search is streamed, one JSON object per line.
    return answer.ok && answer.headers.get("content-type")?.includes("application/json")
      ? lines({ type: "result", data: await answer.json() })
      : answer;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const open = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <App />
    </MemoryRouter>,
  );
// Scoped to the picker: the bedrooms dropdown has options too.
const campusOptions = async () =>
  within(await screen.findByRole("listbox", { name: "Matching campuses" })).getAllByRole("option");
const RESULTS = "/results?campus=nyu-tandon&budget=1800&commute=30&mode=transit&type=any";
const openDetails = async (title: string) => {
  await userEvent.click(await screen.findByRole("button", { name: `Details for ${title}` }));
  return within(screen.getByRole("dialog", { name: title }));
};

describe("search page", () => {
  it("requires an explicit campus choice when several match", async () => {
    const fetchMock = mockApi();
    const user = userEvent.setup();
    open("/");
    await user.type(screen.getByRole("combobox", { name: "Campus" }), "NYU");
    expect(await campusOptions()).toHaveLength(2);

    await user.keyboard("{Enter}");
    await user.click(screen.getByRole("button", { name: "Search homes" }));
    expect(screen.getByText("Choose a campus from the list.")).toBeVisible();
    expect(fetchMock.mock.calls.some(([url]) => url.includes("/api/search"))).toBe(false);
  });

  it("lets a keyboard user pick a campus and sends the chosen settings", async () => {
    const fetchMock = mockApi();
    const user = userEvent.setup();
    open("/");
    await user.type(screen.getByRole("combobox", { name: "Campus" }), "NYU");
    await campusOptions();
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(screen.getByRole("group", { name: "Campus" })).toHaveTextContent("Washington Square");

    const budget = screen.getByLabelText("Monthly budget");
    await user.clear(budget);
    await user.type(budget, "$1,500");
    await user.selectOptions(screen.getByLabelText("Housing type"), "Studio");
    await user.selectOptions(screen.getByLabelText("Longest commute"), "20 min");
    await user.selectOptions(screen.getByLabelText("Travel by"), "Walking");
    await user.click(screen.getByRole("button", { name: "Search homes" }));

    await screen.findByRole("heading", { level: 1, name: /Homes near/ });
    const call = fetchMock.mock.calls.find(([url]) => url.includes("/api/search"))!;
    expect(JSON.parse(call[1]!.body as string)).toMatchObject({
      campus_id: "nyu-washington-square",
      max_monthly_budget_cents: 150_000,
      housing_type: "studio",
      max_commute_minutes: 20,
      travel_mode: "walking",
    });
  });

  it("opens a campus from its photo with the filters already set", async () => {
    mockApi();
    const user = userEvent.setup();
    open("/");
    await user.selectOptions(screen.getByLabelText("Housing type"), "Studio");
    const campuses = screen.getByRole("region", { name: "Browse by campus" });
    expect(within(campuses).getAllByRole("link")).toHaveLength(CAMPUSES.length);
    expect(within(campuses).getByRole("link", { name: /UConn Storrs/ })).toHaveAttribute(
      "href",
      "/results?campus=uconn-storrs&budget=1800&commute=30&mode=transit&type=studio",
    );
    expect(await within(campuses).findByRole("link", { name: /Northeastern Oakland.*No demo homes yet/ })).toBeVisible();
  });

  it("shows every campus the server knows, each with a credited photo", async () => {
    const facts = (c: { id: string; university_name: string; campus_name: string; city: string; state: string }) =>
      [c.id, c.university_name, c.campus_name, c.city, c.state].join("|");
    expect(CAMPUSES.map(facts).sort()).toEqual((catalog as Parameters<typeof facts>[0][]).map(facts).sort());

    mockApi();
    open("/credits");
    await screen.findByRole("heading", { level: 1, name: "Photo credits" });
    for (const p of [HERO, ...CAMPUSES.map((c) => c.photo)]) {
      expect(p.small && p.large).toBeTruthy();
      expect(screen.getByRole("link", { name: `Original photo of ${p.shows}` })).toHaveAttribute("href", p.source);
    }
  });

  it("goes to the campuses from another page", async () => {
    mockApi();
    Element.prototype.scrollIntoView = vi.fn();
    open("/saved");
    await userEvent.click(screen.getByRole("link", { name: "Campuses" }));
    expect(await screen.findByRole("heading", { name: "Browse by campus" })).toHaveFocus();
  });

  it("explains an invalid budget", async () => {
    mockApi();
    const user = userEvent.setup();
    open("/?campus=nyu-tandon&budget=5");
    await screen.findByRole("group", { name: "Campus" });
    await user.click(screen.getByRole("button", { name: "Search homes" }));
    expect(screen.getByLabelText("Monthly budget")).toHaveAccessibleDescription(/whole dollar amount/);
  });

  it("searches an edited search before a slow server returns the campus name", async () => {
    const api = mockApi();
    const answer = api.getMockImplementation()!;
    api.mockImplementation((url, init) =>
      url.includes("/api/campuses") ? new Promise(() => {}) : answer(url, init),
    );
    const user = userEvent.setup();
    open("/?campus=nyu-tandon&budget=1800");
    expect(await screen.findByText("Loading your campus…")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Search homes" }));
    expect(await screen.findByRole("article", { name: "Mystery share" })).toBeVisible();
  });

  it("keeps a campus being changed empty when the old name arrives late", async () => {
    const api = mockApi();
    const answer = api.getMockImplementation()!;
    let arrive = () => {};
    api.mockImplementation(async (url, init) => {
      if (url.includes("/api/campuses")) await new Promise<void>((done) => (arrive = done));
      return answer(url, init);
    });
    const user = userEvent.setup();
    open("/?campus=nyu-tandon&budget=1800");
    await user.click(await screen.findByRole("button", { name: /^Change/ }));
    await act(async () => arrive());
    expect(screen.getByRole("combobox", { name: "Campus" })).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "Search homes" }));
    expect(screen.getByText("Choose a campus from the list.")).toBeVisible();
  });
});

describe("results page", () => {
  it("marks demo data and keeps unknown values out of the confirmed fits", async () => {
    mockApi();
    open(RESULTS);
    const card = await screen.findByRole("article", { name: "Mystery share" });
    expect(within(card).getByText("Demo — fictional data")).toBeVisible();
    expect(within(card).getByText("Commute unknown")).toBeVisible();
    expect(within(card).getByText("Utilities not stated")).toBeVisible();
    expect(within(card).queryByRole("link")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Fits your search" })).toBeNull();
    expect(screen.getByRole("heading", { name: /Might fit/ })).toBeVisible();
    expect(await screen.findByText(/1 home isn’t on the map/)).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: /Show on map/ })).toBeNull();
    const details = await openDetails("Mystery share");
    expect(details.getAllByText("Not stated").length).toBeGreaterThan(2);
    expect(details.getByText(/this home is fictional/)).toBeVisible();
    expect(details.queryByRole("link")).toBeNull(); // not even an address search
  });

  it("shows the empty state with reasons", async () => {
    mockApi(() => Response.json(response({ incomplete: [] })));
    open(RESULTS);
    expect(await screen.findByText("No demo homes fit this search")).toBeVisible();
    expect(screen.getByText("3 over your budget")).toBeVisible();
  });

  it("shows a separate no-coverage state", async () => {
    mockApi(() => Response.json(response({ coverage: "none", incomplete: [], excluded: {} })));
    open(RESULTS);
    expect(await screen.findByRole("heading", { name: /No listings for/ })).toBeVisible();
  });

  it("shows loading, then an error, then recovers on retry", async () => {
    let fail = true;
    mockApi(async () => {
      if (fail) throw new TypeError("offline");
      return Response.json(response());
    });
    const user = userEvent.setup();
    open(RESULTS);
    expect(screen.getByRole("heading", { name: "Searching for homes…" })).toBeVisible();
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t reach");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("article", { name: "Mystery share" })).toBeVisible();
  });

  it("does not run a search from a broken link", () => {
    const fetchMock = mockApi();
    open("/results?campus=nyu-tandon&budget=1800&commute=30&mode=teleport&type=any");
    expect(screen.getByRole("heading", { name: "This search link is incomplete" })).toBeVisible();
    expect(fetchMock.mock.calls.some(([url]) => url.includes("/api/search"))).toBe(false);
  });
});

function importedResponse(listing: Partial<Listing> = {}, rest: Partial<SearchResponse> = {}) {
  const base = response();
  const result = base.incomplete[0]!;
  return response({
    source_mode: "imported",
    incomplete: [
      {
        ...result,
        warnings: ["stale_source"],
        commute: { ...result.commute, method: "not_calculated", unavailable_reason: "routing_off" },
        listing: {
          ...result.listing,
          source_kind: "imported",
          source_name: "Test Source",
          source_url: "https://listings.example.com/7",
          source_checked_at: "2026-11-01T00:00:00Z",
          rent_cents: 30_000,
          rent_period: "week",
          ...listing,
        },
      },
    ],
    ...rest,
  });
}

describe("imported listings", () => {
  it("shows source, link, check date and staleness, and never the demo label", async () => {
    mockApi(() => Response.json(importedResponse()), "imported");
    open(RESULTS);
    const card = await screen.findByRole("article", { name: "Mystery share" });
    expect(within(card).getByText("Imported from Test Source")).toBeVisible();
    expect(within(card).getByText(/may be out of date/)).toBeVisible();
    expect(within(card).getByText(/Averaged from \$300 per week/)).toBeVisible();
    const link = within(card).getByRole("link", { name: /View original on listings.example.com/ });
    expect(link).toHaveAttribute("href", "https://listings.example.com/7");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
    expect(await screen.findByRole("complementary", { name: "Data notice" })).toBeVisible();
    expect(screen.queryByText(/fictional/)).toBeNull();
    const details = await openDetails("Mystery share");
    expect(details.getByText(/checked on Nov 1, 2026.*didn’t say/)).toBeVisible();
  });

  it("credits a permitted photo and falls back to the icon if it fails", async () => {
    const photo = { image_url: "https://example.com/a.jpg", image_attribution: "Test Photographer" };
    mockApi(() => Response.json(importedResponse(photo)), "imported");
    open(RESULTS);
    const image = await screen.findByRole("img", { name: "Photo of Mystery share" });
    expect(screen.getByText("Photo: Test Photographer")).toBeVisible();
    fireEvent.error(image);
    expect(screen.queryByRole("img", { name: "Photo of Mystery share" })).toBeNull();
  });

  const errors = [{ provider: "imported", code: "storage", message: "We couldn’t read them." }];

  it("reports a failed source instead of an empty result", async () => {
    mockApi(
      () => Response.json(importedResponse({}, { coverage: "unknown", incomplete: [], errors })),
      "imported",
    );
    open(RESULTS);
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn’t read them.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  it("warns when results are partial", async () => {
    mockApi(() => Response.json(importedResponse({}, { errors })), "imported");
    open(RESULTS);
    expect(await screen.findByRole("alert")).toHaveTextContent("Some information may be missing.");
    expect(screen.getByRole("article")).toBeVisible();
  });

  it("offers no import form in demo mode", async () => {
    mockApi();
    open("/import");
    expect(await screen.findByText(/showing demo data/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Import listings" })).toBeNull();
  });
});

function match(id: string, title: string, cost: number, minutes: number, score: number): SearchResult {
  const base = response().incomplete[0]!;
  return {
    ...base,
    match_status: "match",
    score,
    score_breakdown: {
      affordability: 0.2,
      commute: 0.6,
      affordability_weight: 0.5,
      commute_weight: 0.5,
    },
    listing: {
      ...base.listing,
      id,
      title,
      latitude: 40.69,
      longitude: -73.5 - minutes / 50,
      location_precision: "area",
      mandatory_monthly_fees_cents: 0,
    },
    commute: { ...base.commute, estimated_minutes: minutes, status: "available" },
    budget: { ...base.budget, known_recurring_cost_cents: cost, one_time_costs_cents: 50_000 },
  };
}

const MATCHES = [
  match("a", "Alpha", 150_000, 12, 40),
  match("b", "Bravo", 120_000, 25, 35.4),
  match("c", "Charlie", 170_000, 5, 30),
  match("d", "Delta", 175_000, 28, 5),
];
const four = () => Response.json(response({ matches: MATCHES, incomplete: [] }));
const cardOrder = () =>
  screen.getAllByRole("article").map((c) => within(c).getByRole("heading", { level: 3 }).textContent);

describe("ranking, map and comparison", () => {
  it("sorts by match first and explains the score", async () => {
    mockApi(four);
    const user = userEvent.setup();
    open(RESULTS);
    const card = await screen.findByRole("article", { name: "Alpha" });
    expect(cardOrder()).toEqual(["Alpha", "Bravo", "Charlie", "Delta"]);
    await user.click(within(card).getByRole("button", { name: /^Details/ }));
    const details = within(screen.getByRole("dialog", { name: "Alpha" }));
    expect(details.getByText(/Cost: 20% of your budget left over, weighted 50%/)).toBeVisible();
    expect(details.getByText(/Total 40.0/)).toBeVisible();
    await user.click(details.getByRole("button", { name: "Close" }));

    await user.selectOptions(screen.getByLabelText("Sort by"), "commute");
    expect(cardOrder()).toEqual(["Charlie", "Alpha", "Bravo", "Delta"]);
    await user.selectOptions(screen.getByLabelText("Sort by"), "cost-asc");
    expect(cardOrder()).toEqual(["Bravo", "Alpha", "Charlie", "Delta"]);
  });

  it("keeps the map marker and the card in step, both ways", async () => {
    mockApi(four);
    const user = userEvent.setup();
    open(RESULTS);
    const marker = () => screen.getByRole("button", { name: /^Bravo, \$1,200 a month/, hidden: true });
    const inCard = async () =>
      (await screen.findAllByRole("button", { name: "Show on map Bravo" }))[0]!;

    expect(await inCard()).toHaveAttribute("aria-pressed", "false");
    await waitFor(marker); // the map loads after the list
    fireEvent.click(marker());
    expect(await inCard()).toHaveAttribute("aria-pressed", "true");
    expect(marker()).toHaveAttribute("aria-pressed", "true");

    await user.click((await screen.findAllByRole("button", { name: "Show on map Alpha" }))[0]!);
    expect(marker()).toHaveAttribute("aria-pressed", "false");
    expect(
      screen.getByRole("button", { name: /^Alpha, .*approximate area/, hidden: true }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("shares one marker between homes that would cover each other", async () => {
    const at = { latitude: 40.69, longitude: -73.9 };
    const [a, b, c] = MATCHES.map((m) => ({ ...m, listing: { ...m.listing, ...at } }));
    mockApi(() => Response.json(response({ matches: [a!, b!, c!], incomplete: [] })));
    open(RESULTS);
    const marker = () => screen.getByRole("button", { name: /^3 homes: Alpha; Bravo; Charlie/, hidden: true });
    await screen.findByRole("article", { name: "Alpha" });
    await waitFor(marker); // the map loads after the list
    expect(marker()).toHaveTextContent("3 homes");
    fireEvent.click(marker());
    expect(marker()).toHaveTextContent("$1,500 (1 of 3)");
    fireEvent.click(marker());
    expect(marker()).toHaveTextContent("$1,200 (2 of 3)");
  });

  it("zooms in on a crowded marker instead of stepping through it", async () => {
    const crowd = Array.from({ length: 8 }, (_, i) => {
      const home = match(`n${i}`, `Near ${i}`, 150_000, 10, 40);
      return { ...home, listing: { ...home.listing, latitude: 40.69 + i / 5000, longitude: -73.9 } };
    });
    mockApi(() => Response.json(response({ matches: crowd, incomplete: [] })));
    open(RESULTS);
    const marker = await screen.findByRole("button", { name: /^8 homes, zoom in/, hidden: true });
    fireEvent.click(marker);
    expect(screen.queryByRole("button", { pressed: true, name: /homes|Near/, hidden: true })).toBeNull();
  });

  it("compares at most three homes and shows unknowns", async () => {
    mockApi(four);
    const user = userEvent.setup();
    open(RESULTS);
    await user.click(await screen.findByRole("checkbox", { name: "Compare Alpha" }));
    expect(screen.getByRole("button", { name: "Compare" })).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: "Compare Bravo" }));
    await user.click(screen.getByRole("checkbox", { name: "Compare Charlie" }));
    expect(screen.getByRole("checkbox", { name: "Compare Delta" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Compare" }));
    const table = within(screen.getByRole("dialog", { name: "Compare homes" }));
    expect(table.getAllByRole("columnheader")).toHaveLength(4);
    expect(table.getAllByText(/Plus unknown .*utilities/)).toHaveLength(3);
    expect(table.getAllByText("$500")).toHaveLength(3);

    await user.click(table.getByRole("button", { name: "Remove Alpha" }));
    expect(table.getAllByRole("columnheader")).toHaveLength(3);
    await user.click(table.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Compare Delta" })).toBeEnabled();
  });

  it("applies filter changes to a new search and keeps the page in place", async () => {
    const fetchMock = mockApi(four);
    const user = userEvent.setup();
    open(RESULTS);
    await user.click(await screen.findByRole("checkbox", { name: "Compare Alpha" }));
    const searches = () => fetchMock.mock.calls.filter(([url]) => url.includes("/api/search"));

    await user.selectOptions(screen.getByLabelText("Budget covers"), "with_utilities");
    await user.selectOptions(screen.getByLabelText("What matters more"), "commute");
    await waitFor(() => expect(searches().length).toBeGreaterThan(1));
    expect(JSON.parse(searches().at(-1)![1]!.body as string)).toMatchObject({
      budget_basis: "with_utilities",
      priority: "commute",
      max_monthly_budget_cents: 180_000,
    });
    expect(screen.getByRole("checkbox", { name: "Compare Alpha" })).toBeChecked();

    // An unfinished budget waits instead of searching for something nobody asked for.
    const before = searches().length;
    await user.clear(screen.getByLabelText("Budget per month"));
    expect(screen.getByLabelText("Budget per month")).toBeInvalid();
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(searches()).toHaveLength(before);
  });
});

describe("commuteNote", () => {
  const base = response().incomplete[0]!.commute;
  it("tells demo, estimated and unknown apart", () => {
    expect(commuteNote({ ...base, estimated_minutes: 5 })).toBe("Made-up demo time, one way");
    expect(
      commuteNote({
        ...base,
        method: "routing_service",
        provider: "Transitous",
        estimated_minutes: 5,
        distance_meters: 1609,
        assumption: "Walking pace",
      }),
    ).toBe("Estimate from Transitous. 1.0 mi. Walking pace");
    for (const [reason, text] of [
      ["routing_off", /aren’t turned on/],
      ["no_location", /no exact location/],
      ["service_error", /didn’t answer/],
      ["over_limit", /Not checked/],
    ] as const)
      expect(commuteNote({ ...base, method: "not_calculated", unavailable_reason: reason })).toMatch(text);
  });
});

describe("RentCast listings", () => {
  // Invented record shaped like RentCast's documented response. Not a real home.
  function rentcast(id: string, change: Partial<Listing> = {}): SearchResult {
    const base = response().incomplete[0]!;
    return {
      ...base,
      listing: {
        ...base.listing,
        id,
        title: `TEST ONLY ${id}`,
        provider: "rentcast",
        source_name: "RentCast",
        source_kind: "rentcast",
        housing_type: "entire_home",
        rent_scope: "whole_unit",
        listing_status: "listed",
        source_url: null,
        source_checked_at: "2026-12-20T03:00:00Z",
        listed_on: "2026-12-01",
        ...change,
      },
      commute: { ...base.commute, method: "not_calculated", unavailable_reason: "routing_off" },
    };
  }
  const serve = (incomplete: SearchResult[], change: Partial<SearchResponse> = {}) =>
    mockApi(
      () =>
        Response.json(
          response({
            source_mode: "rentcast",
            incomplete,
            notes: ["Covers homes within 2 miles of campus in a straight line."],
            source_fetched_at: "2026-12-24T12:00:00Z",
            ...change,
          }),
        ),
      "rentcast",
    );

  it("shows source, freshness and contact without inventing a listing link", async () => {
    serve([
      rentcast("a", {
        listed_by: "Test Realty",
        contact_phone: "5555550100",
        contact_url: "https://office.example",
        mls_number: "TestMLS 42",
      }),
    ]);
    open(RESULTS);
    const card = within(await screen.findByRole("article"));
    expect(card.getByText("Real listing from RentCast")).toBeVisible();
    expect(card.queryByRole("link")).toBeNull();
    const details = await openDetails("TEST ONLY a");
    expect(details.getByText(/last saw this listing active on Dec (19|20), 2026/)).toBeVisible();
    expect(details.getByText(/First listed Dec 1, 2026/)).toBeVisible();
    expect(details.getByText(/doesn’t give a link to the original listing/)).toBeVisible();
    expect(details.queryByText(/View original/)).toBeNull();
    expect(details.getByText("Listed by Test Realty")).toBeVisible();
    expect(details.getByRole("link", { name: "(555) 555-0100" })).toHaveAttribute("href", "tel:+15555550100");
    expect(details.getByRole("link", { name: /Lister’s website/ })).toHaveAttribute("href", "https://office.example");
    expect(card.queryByText(/Demo/)).toBeNull();
    expect(screen.getByText(/Real listings from RentCast\./)).toBeVisible();
    expect(screen.getByText(/Requested from RentCast on Dec 24, 2026.*within 2 miles/)).toBeVisible();
    expect(screen.queryByRole("link", { name: "Import listings" })).toBeNull();
  });

  it("offers a Google search for an exact address, and says it isn’t the listing", async () => {
    serve([rentcast("a", { address_or_area: "12 Test St, Brooklyn, NY 11201", latitude: 40.69, longitude: -73.98, location_precision: "exact" })]);
    open(RESULTS);
    const details = await openDetails("TEST ONLY a");
    const link = details.getByRole("link", { name: /^Search Google for this address/ });
    expect(new URL(link.getAttribute("href")!).searchParams.get("q")).toBe('"12 Test St, Brooklyn, NY 11201" rent');
    expect(details.getByText(/We don’t have the original listing/)).toBeVisible();
    expect(details.queryByText(/View original/)).toBeNull();
  });

  it("doesn’t claim a suspiciously cheap rent covers the entire home", async () => {
    serve([rentcast("a", { rent_scope: "unknown", bedrooms: 6 })]);
    open(RESULTS);
    const card = within(await screen.findByRole("article"));
    expect(card.getByText(/It may be for one room or a mistake/)).toBeVisible();
    expect(card.getByText(/, for the entire home or one room/)).toBeVisible();
    expect(card.getByText(/^Entire home or one room ·/)).toBeVisible();
  });

  it("says so when nobody is named", async () => {
    serve([rentcast("a")]);
    open(RESULTS);
    const details = await openDetails("TEST ONLY a");
    expect(details.getByText(/didn’t name who listed it either/)).toBeVisible();
  });

  it("shows 20 at a time and still reaches the rest from the map", async () => {
    const homes = Array.from({ length: 45 }, (_, i) =>
      rentcast(`h${String(i).padStart(2, "0")}`, {
        latitude: 40 + i,
        longitude: -73,
        location_precision: "exact",
      }),
    );
    serve(homes);
    const user = userEvent.setup();
    open(RESULTS);
    expect(await screen.findAllByRole("article")).toHaveLength(20);
    expect(screen.getByText(/Showing 20 of 45/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Show more" }));
    expect(screen.getAllByRole("article")).toHaveLength(40);
    fireEvent.click(screen.getByRole("button", { name: /^TEST ONLY h44/, hidden: true }));
    expect(screen.getAllByRole("article")).toHaveLength(41); // only the chosen one is added
    expect(screen.getByRole("article", { name: "TEST ONLY h44" })).toBeInTheDocument();
  });

  it("keeps saved listings on screen when the monthly allowance runs out", async () => {
    const message = "This month’s allowance for the RentCast listing service is used up.";
    serve([rentcast("a")], { errors: [{ provider: "rentcast", code: "quota", message }] });
    open(RESULTS);
    expect(await screen.findByRole("article")).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent(message);
  });
});

describe("provisional results and missing transit", () => {
  const base = response().incomplete[0]!;
  const home = (minutes: number | null, change: Partial<SearchResult> = {}): SearchResult => ({
    ...base,
    listing: { ...base.listing, id: "r1", title: "TEST ONLY home", source_kind: "imported" },
    commute: {
      ...base.commute,
      method: "routing_service",
      provider: "Transitous",
      estimated_minutes: minutes,
      status: minutes === null ? "unavailable" : "available",
      unavailable_reason: minutes === null ? "no_route" : null,
    },
    ...change,
  });
  const scored = home(15, {
    match_status: "provisional",
    score: 38.2,
    score_breakdown: { affordability: 0.264, commute: 0.5, affordability_weight: 0.5, commute_weight: 0.5 },
    reason_codes: ["within_commute", "fees_unknown"],
  });
  const show = (change: Partial<SearchResponse>) => {
    const fetchMock = mockApi(() => Response.json(response({ source_mode: "imported", incomplete: [], ...change })), "imported");
    open(RESULTS);
    return fetchMock;
  };

  it("labels a provisional score and names what is unverified", async () => {
    show({ provisional: [scored] });
    const card = within(await screen.findByRole("article"));
    expect(card.getByText("provisional")).toBeVisible();
    const details = await openDetails("TEST ONLY home");
    expect(details.getByText("Provisional score.")).toBeVisible();
    expect(details.getByText(/Fees and utilities are unverified and could raise the cost/)).toBeVisible();
    expect(screen.getByRole("heading", { name: "Fits on rent and commute" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Fits your search" })).toBeNull();
    expect(screen.getByText("No confirmed fits. 1 imported home fits on rent and commute")).toBeVisible();
  });

  it("offers other ways to travel when no transit route is found", async () => {
    const fetchMock = show({ incomplete: [home(null)] });
    expect(await screen.findByRole("heading", { name: "No public transit routes found" })).toBeVisible();
    expect(screen.getByText(/It may not have every local bus/)).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Show driving times" }));
    await waitFor(() =>
      expect(JSON.parse(String(fetchMock.mock.lastCall![1]!.body)).travel_mode).toBe("driving"),
    );
  });

  it("calls a transit search that ends in a walk a walk", async () => {
    show({ provisional: [{ ...scored, commute: { ...scored.commute, walk_only: true } }] });
    const card = within(await screen.findByRole("article"));
    expect(card.getByText(/min walking/)).toBeVisible();
    expect(card.queryByText(/min by public transit/)).toBeNull();
  });

  it("warns about missing local buses even when some homes have a time", async () => {
    show({ campus: { ...TANDON, local_transit_data: false }, provisional: [scored] });
    expect(await screen.findByRole("heading", { name: "Local bus times aren’t available here" })).toBeVisible();
  });

  it("doesn’t say transit is missing when some homes have it", async () => {
    show({ provisional: [scored], incomplete: [home(null)] });
    await screen.findAllByRole("article");
    expect(screen.queryByRole("heading", { name: "No public transit routes found" })).toBeNull();
  });

  it("shows known fees that a rent-only budget leaves out", async () => {
    const fees = { ...base.listing, mandatory_monthly_fees_cents: 7_500 };
    show({ matches: [home(15, { match_status: "match", listing: fees, budget: { ...base.budget, basis: "rent_only", unknown_recurring_items: [] } })] });
    const card = within(await screen.findByRole("article"));
    expect(card.getByText(/^Rent only, for/)).toBeVisible();
    expect(card.getByText("Plus $75 / month in required fees")).toBeVisible();
  });
});

describe("agent activity", () => {
  const RESULTS = "/results?campus=nyu-tandon&budget=1800&commute=30&mode=transit&type=any";
  const run = (agent: AgentName, status: AgentRun["status"], summary: string): AgentRun => ({
    search_id: "s1",
    agent,
    status,
    summary,
    started_at: null,
    finished_at: null,
    duration_ms: status === "running" ? null : 1234,
    attempts: 1,
    counts: {},
    error_code: null,
    model_usage: null,
  });

  it("shows each agent as the server reports it, then a record of the search", async () => {
    let send!: (event: unknown) => void;
    let close!: () => void;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder();
        send = (event) => {
          // Split mid-line, as a network may.
          const text = JSON.stringify(event) + "\n";
          controller.enqueue(encoder.encode(text.slice(0, 9)));
          controller.enqueue(encoder.encode(text.slice(9)));
        };
        close = () => controller.close();
      },
    });
    mockApi(() => new Response(body, { headers: { "content-type": "application/x-ndjson" } }));
    open(RESULTS);

    const progress = within(await screen.findByRole("region", { name: "Search progress" }));
    expect(progress.getByText("Starting your search")).toBeVisible();
    await userEvent.click(progress.getByRole("button", { name: "Show each step" }));
    expect(progress.getAllByText("Waiting")).toHaveLength(5);
    act(() => send({ type: "agent", run: run("campus", "completed", "Found Tandon") }));
    act(() => send({ type: "agent", run: run("housing", "running", "Collecting listings") }));
    // Once in the line that sums up the search, once in its step.
    expect(await progress.findAllByText("Collecting listings")).toHaveLength(2);
    expect(progress.getByText("Found Tandon")).toBeVisible();
    expect(progress.getByText("Done, 1.2 s")).toBeVisible();
    expect(progress.getAllByText("Waiting")).toHaveLength(3);

    const runs = [run("campus", "completed", "Found Tandon"), run("budget", "failed", "No costs")];
    act(() => send({ type: "result", data: response({ agent_runs: runs }) }));
    act(() => close());
    await userEvent.click(await screen.findByText("How this search ran"));
    expect(screen.getByText("No AI wrote any of these results.", { exact: false })).toBeVisible();
    expect(screen.getByText("Failed, 1.2 s")).toBeVisible();
  });

  it("explains a search that fails or is cut off", async () => {
    mockApi(() => lines({ type: "error", code: "failed", message: "We couldn’t finish this search." }));
    open(RESULTS);
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn’t finish this search.");
    cleanup();
    mockApi(() => lines({ type: "agent", run: run("campus", "running", "Finding") }));
    open(RESULTS);
    expect(await screen.findByRole("alert")).toHaveTextContent("We lost the connection");
  });

  it("labels an AI note and never drops the standard explanation", async () => {
    const noted = response();
    noted.incomplete[0]!.ai_note = "A short note.";
    mockApi(() => Response.json(noted));
    open(RESULTS);
    expect(await screen.findByRole("article")).toHaveTextContent("AI note: A short note.");
    const details = await openDetails("Mystery share");
    expect(details.getByText("A short note.")).toBeVisible();
    expect(details.getByText("The source does not say everything.")).toBeVisible();
  });
});

describe("the conversation", () => {
  const reply = (change: Partial<AssistantReply> = {}): AssistantReply => ({
    settings: {
      ...NOTHING_STATED,
      campus_id: TANDON.id,
      max_monthly_budget_cents: 150_000,
      roommates: 2,
      max_commute_minutes: 20,
      travel_mode: "walking",
    },
    campus: TANDON,
    campus_choices: [],
    reply: "Is this right?",
    summary: ["$1,500 a month for you"],
    ask: "confirm",
    options: ["Search"],
    action: "confirm",
    sort: null,
    compare: null,
    ...change,
  });
  /** Answers each message in turn, and searches as usual. */
  function converse(replies: AssistantReply[], data = response({ matches: MATCHES, incomplete: [] })) {
    const api = mockApi(() => Response.json(data));
    const usual = api.getMockImplementation()!;
    api.mockImplementation((url, init) =>
      url.endsWith("/api/assistant") ? Promise.resolve(Response.json(replies.shift())) : usual(url, init),
    );
    const sent = (path: string) =>
      api.mock.calls.filter(([url]) => url.includes(path)).map(([, init]) => JSON.parse(String(init!.body)));
    return { turns: () => sent("/api/assistant"), searches: () => sent("/api/search") };
  }
  const say = async (label: string, words: string) => {
    await userEvent.type(screen.getByRole("textbox", { name: label }), words);
    await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
  };

  it("fills in the form, waits for a yes, then searches and explains", async () => {
    const { turns, searches } = converse([reply(), reply({ action: "search", ask: null, options: [], reply: "Searching now." })]);
    open("/?type=studio");
    await userEvent.click(screen.getByRole("button", { name: "Describe it instead" }));
    await say("Describe what you want", "a place");
    expect(await screen.findByText("Is this right?")).toBeVisible();
    expect(within(screen.getByRole("list", { name: "Your search so far" })).getByText(/\$1,500/)).toBeVisible();
    expect(screen.getByLabelText(/^Monthly budget/)).toHaveValue("1500");
    expect(screen.getByLabelText("Roommates")).toHaveValue("2");
    expect(screen.getByLabelText("Housing type")).toHaveValue("studio");
    expect(screen.getByText(/split evenly 3 ways, so up to \$4,500 together/)).toBeVisible();
    expect(searches()).toHaveLength(0);

    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    const log = within(await screen.findByRole("log", { name: "Conversation" }));
    expect(await log.findByText("4 demo homes fit on rent and commute.")).toBeVisible();
    expect(log.getByText(/^Cheapest: Bravo/)).toBeVisible();
    expect(log.getByText("So $500 more a month saves 20 min each way.")).toBeVisible();
    expect(turns()[1]).toMatchObject({ text: "Search", asked: "confirm", searched: false, settings: { roommates: 2 } });
    expect(searches()[0]).toMatchObject({ roommates: 2, housing_type: "studio", max_monthly_budget_cents: 150_000 });
  });

  it("asks which campus, and never picks one", async () => {
    const { turns } = converse([
      reply({ campus: null, campus_choices: [TANDON, SQUARE], action: "ask", ask: "campus", settings: NOTHING_STATED }),
      reply({ campus: SQUARE }),
    ]);
    open("/");
    await userEvent.click(screen.getByRole("button", { name: "Describe it instead" }));
    await say("Describe what you want", "NYU");
    const choice = within(await screen.findByRole("group", { name: "Which campus?" }));
    expect(screen.getByRole("combobox", { name: "Campus" })).toHaveValue("");
    await userEvent.click(choice.getByRole("button", { name: /Washington Square/ }));
    await waitFor(() => expect(screen.getByRole("group", { name: "Campus" })).toHaveTextContent("Washington Square"));
    expect(turns()[1]).toMatchObject({ text: "", settings: { campus_id: SQUARE.id } });
  });

  it("carries on from the results: changes the search, sorts and compares", async () => {
    const now = { ...NOTHING_STATED, campus_id: TANDON.id, max_monthly_budget_cents: 180_000, max_commute_minutes: 45 };
    const { turns, searches } = converse([
      reply({ settings: { ...now, area: "Brooklyn" }, action: "search", sort: "cost", ask: null }),
      reply({ settings: { ...now, area: "Brooklyn" }, action: "compare", compare: 3, ask: null }),
    ]);
    open(RESULTS);
    await screen.findByRole("article", { name: "Alpha" });
    await say("Change this search in your own words", "cheaper, only Brooklyn, 45 minutes");
    await waitFor(() => expect(searches().at(-1)).toMatchObject({ area: "Brooklyn", max_commute_minutes: 45 }));
    expect(turns()[0]).toMatchObject({ searched: true, settings: { campus_id: TANDON.id, max_commute_minutes: 30 } });
    expect(cardOrder()[0]).toBe("Bravo");
    await waitFor(() => expect(conversation.get().awaitingResults).toBe(false));

    await say("Change this search in your own words", "compare the best three");
    const table = within(await screen.findByRole("dialog", { name: "Compare homes" }));
    expect(table.getAllByRole("columnheader")).toHaveLength(4);
  });
});

describe("sharing a home", () => {
  const base = response().incomplete[0]!;
  const whole: SearchResult = {
    ...base,
    match_status: "match",
    listing: {
      ...base.listing,
      title: "Big home",
      housing_type: "entire_home",
      rent_scope: "whole_unit",
      rent_cents: 405_000,
      monthly_rent_cents: 405_000,
      mandatory_monthly_fees_cents: 6_000,
      bedrooms: 3,
    },
    budget: {
      ...base.budget,
      known_recurring_cost_cents: 137_000,
      total_known_monthly_cents: 137_000,
      split_between: 3,
      unsplit_cost_cents: 411_000,
      unknown_recurring_items: ["utilities"],
    },
  };

  it("never shows a share without the price of the whole home", async () => {
    mockApi(() => Response.json(response({ matches: [whole], incomplete: [] })));
    open(`${RESULTS}&roommates=2`);
    const card = within(await screen.findByRole("article", { name: "Big home" }));
    expect(card.getByText("$1,370")).toBeVisible();
    expect(card.getByText("Whole home $4,110, split 3 ways")).toBeVisible();
    expect(card.getByText("Your share of rent plus required fees")).toBeVisible();
    const details = await openDetails("Big home");
    expect(details.getByRole("row", { name: "Rent $4,050 $1,350" })).toBeVisible();
    expect(details.getByRole("row", { name: "Utilities Not stated Not stated" })).toBeVisible();
    expect(details.getByText(/ask what happens if someone leaves/)).toBeVisible();
  });

  it("says which amounts in a comparison are for the whole home", async () => {
    const shared: SearchResult = {
      ...whole,
      listing: { ...whole.listing, id: "shared", utilities_cents: 18_000 },
      budget: { ...whole.budget, one_time_costs_cents: 405_000, unknown_recurring_items: [] },
    };
    const room: SearchResult = {
      ...base,
      match_status: "match",
      listing: { ...base.listing, id: "room", title: "Room", mandatory_monthly_fees_cents: 4_000 },
    };
    mockApi(() => Response.json(response({ matches: [shared, room], incomplete: [] })));
    open(`${RESULTS}&roommates=2`);
    await userEvent.click(await screen.findByRole("button", { name: "Compare top 2" }));
    const table = within(await screen.findByRole("dialog", { name: "Compare homes" }));
    for (const label of ["Rent", "Required fees", "Utilities", "One-time costs"]) {
      const cells = within(table.getByRole("rowheader", { name: label }).closest("tr")!).getAllByRole("cell");
      // The room costs less, so it comes first.
      expect(cells[0]).not.toHaveTextContent("For the whole home");
      expect(cells[1]).toHaveTextContent("For the whole home");
    }
    expect(table.getByText("Your share, split 3 ways")).toBeVisible();
  });
});

describe("outside searches", () => {
  it("are kept apart from the results, and offered when there are none", async () => {
    mockApi(() => Response.json(response({ coverage: "none", incomplete: [], excluded: {} })));
    open(RESULTS);
    const more = within(await screen.findByRole("region", { name: "Find more listings" }));
    expect(more.getByText(/CampusNest hasn’t checked anything they show/)).toBeVisible();
    for (const link of more.getAllByRole("link")) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer nofollow");
      expect(link).toHaveAccessibleName(/^Search .*opens in a new tab/);
    }
  });
});
