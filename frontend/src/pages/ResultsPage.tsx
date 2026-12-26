import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { AgentActivity, SearchRecord } from "../components/AgentActivity";
import { CompareDialog } from "../components/CompareDialog";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { FilterBar } from "../components/FilterBar";
import { ListingCard } from "../components/ListingCard";
import { PageHeading } from "../components/PageHeading";
import { useHousingSearch } from "../hooks/useHousingSearch";
import { calendarDate, localDate, campusLabel, money, plural, tripLabel } from "../lib/format";
import { toFormValues, toPreferences, toSearchParams, type FormValues } from "../lib/preferences";
import { MAX_SAVED, rememberSearch, savedHomes, toggleSaved } from "../lib/saved";
import { SORTS, sortResults, type SortKey } from "../lib/sort";
import { useStore } from "../lib/storage";
import type {
  AgentRun,
  ExclusionReason,
  SearchPreferences,
  SearchResponse,
  SearchResult,
} from "../types/api";

// The map library is a third of the code, and the list is useful without it.
const MapPanel = lazy(() => import("../components/MapPanel").then((m) => ({ default: m.MapPanel })));

export function ResultsPage() {
  const [params, setParams] = useSearchParams();
  const preferences = toPreferences(params);

  useEffect(() => {
    document.title = "Search results | CampusNest";
  }, []);

  if (!preferences) {
    return (
      <Notice title="This search link is incomplete">
        <p>Some of its settings are missing or not supported. Check them and search again.</p>
        <Link to={`/?${params}`} className="btn-primary mt-5">
          Edit search
        </Link>
      </Notice>
    );
  }
  return (
    <Results
      preferences={preferences}
      editUrl={`/?${params}`}
      filters={toFormValues(params)}
      onFilter={(values) =>
        setParams(toSearchParams(preferences.campus_id, values), { replace: true })
      }
    />
  );
}

interface FilterProps {
  editUrl: string;
  filters: FormValues;
  onFilter: (values: FormValues) => void;
}

function Results({ preferences, ...rest }: FilterProps & { preferences: SearchPreferences }) {
  const { state, runs, retry } = useHousingSearch(preferences);
  const remembered = useRef<string | null>(null);

  // Remember a search once it has answered. Later filter changes here update the same entry.
  useEffect(() => {
    if (state.status !== "ready" || state.refreshing || state.data.coverage === "unknown") return;
    const search = String(toSearchParams(state.data.campus.id, rest.filters));
    if (search === remembered.current) return;
    rememberSearch(search, campusLabel(state.data.campus), remembered.current);
    remembered.current = search;
  }, [state, rest.filters]);

  if (state.status === "loading") return <LoadingResults runs={runs} />;
  const failure =
    state.status === "error"
      ? state.message
      : state.data.coverage === "unknown"
        ? state.data.errors.map((e) => e.message).join(" ")
        : null;
  if (state.status === "error" || failure) {
    return (
      <Notice title="We couldn’t finish this search" alert>
        <p>{failure} Your search settings are saved in this page’s address.</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <button type="button" className="btn-primary" onClick={retry}>
            Try again
          </button>
          <Link to={rest.editUrl} className="btn-secondary">
            Edit search
          </Link>
        </div>
        <div className="text-base">
          <SearchRecord runs={state.status === "ready" ? state.data.agent_runs : runs} />
        </div>
      </Notice>
    );
  }
  return <LoadedResults data={state.data} refreshing={state.refreshing} runs={runs} {...rest} />;
}

const MAX_COMPARED = 3;
const PAGE = 20;

function LoadedResults({
  data,
  refreshing,
  runs,
  editUrl,
  filters,
  onFilter,
}: FilterProps & { data: SearchResponse; refreshing: boolean; runs: AgentRun[] }) {
  const [sort, setSort] = useState<SortKey>("match");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [comparedIds, setComparedIds] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);
  const [view, setView] = useState<"list" | "map">("list"); // phones only; wide screens show both
  const [shown, setShown] = useState(PAGE); // cards per section
  const saved = useStore(savedHomes);
  const [message, setMessage] = useState(""); // the result of saving or copying
  const mapColumn = useRef<HTMLDivElement>(null);
  const cards = useRef(new Map<string, HTMLElement>());

  const demo = data.source_mode === "demo";
  const live = data.source_mode === "rentcast";
  const kind = demo ? "demo" : live ? "listed" : "imported";
  const all = useMemo(() => [...data.matches, ...data.provisional, ...data.incomplete], [data]);
  const selected = all.find((r) => r.listing.id === selectedId);
  // Homes that no longer pass the filters drop out of the comparison.
  const compared = comparedIds.flatMap((id) => all.find((r) => r.listing.id === id) ?? []);
  const routedBy = all.find((r) => r.commute.method === "routing_service")?.commute.provider;

  const routed = all.filter((r) => r.commute.method === "routing_service");
  const noTransit =
    data.filters.travel_mode === "transit" &&
    routed.length > 0 &&
    (!data.campus.local_transit_data ||
      (!data.excluded.over_commute && routed.every((r) => r.commute.estimated_minutes === null)));

  const matches = useMemo(() => sortResults(data.matches, sort), [data, sort]);
  const provisional = useMemo(() => sortResults(data.provisional, sort), [data, sort]);
  const incomplete = useMemo(() => sortResults(data.incomplete, sort), [data, sort]);
  const selectFromMap = useCallback((id: string) => {
    setSelectedId(id);
    // The card may only be added to the page by this render.
    requestAnimationFrame(() =>
      cards.current.get(id)?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
    );
  }, []);

  // On phones, bring the whole map and the chosen home's summary on screen.
  useEffect(() => {
    if (selectedId && view === "map") mapColumn.current?.scrollIntoView({ block: "nearest" });
  }, [selectedId, view]);

  if (data.coverage === "none") {
    return (
      <Notice title={`No listings for ${campusLabel(data.campus)} yet`}>
        <p>
          {demo
            ? "We know this campus, but we have no listing source for it. Changing your budget or commute won’t help. Demo homes are available for NYU Tandon, NYU Washington Square, Northeastern Boston, UConn Storrs and UConn Hartford."
            : live
              ? "We know this campus, but RentCast has no active listings near it. Changing your budget or commute won’t help."
              : "We know this campus, but none of the imported listings are within 10 miles of it. Changing your budget or commute won’t help."}
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link to="/" className="btn-primary">
            Choose another campus
          </Link>
          {!demo && !live && (
            <Link to="/import" className="btn-secondary">
              Import listings
            </Link>
          )}
        </div>
      </Notice>
    );
  }

  const card = (result: SearchResult) => {
    const id = result.listing.id;
    return (
      <ListingCard
        result={result}
        selected={id === selectedId}
        onShowOnMap={() => {
          setSelectedId(id);
          setView("map");
        }}
        compared={compared.includes(result)}
        compareFull={compared.length >= MAX_COMPARED}
        saved={saved.some((h) => h.id === id)}
        onSave={() =>
          setMessage(
            SAVE_MESSAGE[
              toggleSaved(result, data.campus, String(toSearchParams(data.campus.id, filters)))
            ],
          )
        }
        onCompare={(checked) =>
          setComparedIds(
            checked
              ? [...compared.map((r) => r.listing.id), id]
              : comparedIds.filter((x) => x !== id),
          )
        }
        ref={(element) => {
          if (element) cards.current.set(id, element);
          return () => void cards.current.delete(id);
        }}
      />
    );
  };

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeading>Homes near {campusLabel(data.campus)}</PageHeading>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className="btn-secondary"
            onClick={() =>
              copyAddress().then((copied) =>
                setMessage(
                  copied
                    ? "Link copied. It holds your search settings and nothing else."
                    : "We couldn’t copy the link. Copy this page’s address instead.",
                ),
              )
            }
          >
            Copy link
          </button>
          <Link to={editUrl} className="btn-secondary">
            Edit search
          </Link>
        </div>
      </div>
      <Toast message={message} onDone={() => setMessage("")} />

      <FilterBar values={filters} onChange={onFilter} />
      <ExtraFilters filters={data.filters} />

      {data.errors.length > 0 && (
        <p role="alert" className="mt-6 rounded-lg bg-demo px-4 py-3 text-demo-ink">
          <strong>Some information may be missing.</strong>{" "}
          {data.errors.map((e) => e.message).join(" ")}
        </p>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="font-semibold">
          {refreshing
            ? `Updating results… ${working(runs)}`
            : all.length === 0
              ? `No ${kind} homes fit these filters`
              : summarize(data, kind)}
        </p>
        {all.length > 0 && (
          <label className="flex items-center gap-2 text-sm">
            Sort by
            <select
              className="field w-auto"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
            >
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <div role="group" aria-label="View" className="flex w-full gap-2 lg:hidden">
          {(["list", "map"] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={`flex-1 ${view === v ? "btn-primary" : "btn-secondary"}`}
            >
              {v === "list" ? "List" : "Map"}
            </button>
          ))}
        </div>
      </div>

      <div
        aria-busy={refreshing}
        className={`mt-5 grid items-start gap-6 transition-opacity lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] ${refreshing ? "opacity-60" : ""}`}
      >
        <div className={view === "list" ? "" : "hidden lg:block"}>
          {noTransit && (
            <section className="mb-6 rounded-2xl border border-line bg-mist p-4">
              <h2 className="font-bold">{data.campus.local_transit_data ? "No public transit routes found" : "Local bus times aren’t available here"}</h2>
              <p className="mt-1">
                {data.campus.local_transit_data
                  ? `${routedBy} found none for the homes we checked. It may not have the local bus schedules here, so a route could still exist.`
                  : `${routedBy} has trains and long-distance buses near this campus, but not local bus schedules. Most times shown are for walking the whole way, and a local bus may be quicker.`}{" "}
                Check with the transit agency.
              </p>
              <div className="mt-3 flex flex-wrap gap-3">
                <button type="button" className="btn-secondary" onClick={() => onFilter({ ...filters, mode: "driving" })}>
                  Show driving times
                </button>
                <button type="button" className="btn-secondary" onClick={() => onFilter({ ...filters, mode: "walking" })}>
                  Show walking times
                </button>
              </div>
            </section>
          )}
          {all.length > 0 ? (
            <>
              <ResultSection
                title="Fits your search"
                intro={
                  all.length > data.matches.length || data.matches.length > 1
                    ? "These meet every limit you set. A higher match score means more room under your limits."
                    : "This meets every limit you set."
                }
                results={matches}
                render={card}
                shown={shown}
                selectedId={selectedId}
                onMore={() => setShown(shown + PAGE)}
              />
              <ResultSection
                title="Fits on rent and commute"
                intro="The known costs and estimated commute are within your limits, but fees or other details are unverified. Scores are provisional and could drop once you know the full cost."
                results={provisional}
                render={card}
                shown={shown}
                selectedId={selectedId}
                onMore={() => setShown(shown + PAGE)}
              />
              <ResultSection
                title="Might fit, missing information"
                intro="Nothing here breaks your limits, but the commute or what the rent covers is unknown, so these aren’t scored. Confirm it before counting on one."
                results={incomplete}
                render={card}
                shown={shown}
                selectedId={selectedId}
                onMore={() => setShown(shown + PAGE)}
              />
            </>
          ) : (
            <section>
              <h2 className="text-2xl font-bold">No {kind} homes fit this search</h2>
              <p className="mt-2">Try raising a limit above or choosing a different housing type.</p>
            </section>
          )}
          <Excluded counts={data.excluded} />
          <p className="mt-4 text-sm text-muted">
            {data.source_fetched_at &&
              `Requested from RentCast on ${localDate(data.source_fetched_at)}. `}
            {data.source_last_updated &&
              `${demo ? "Demo data written" : live ? "Newest listing last seen active" : "Newest listing checked"} ${(live ? localDate : calendarDate)(data.source_last_updated)}.`}
            {data.duplicates_removed > 0 &&
              ` ${plural(data.duplicates_removed, "duplicate listing was", "duplicate listings were")} removed.`}
            {data.notes.map((note) => ` ${note}`)}
          </p>
          {routedBy && (
            <p className="mt-1 text-sm text-muted">
              Travel times are estimates from {routedBy} using{" "}
              <a className="underline" href="https://transitous.org/sources/">
                these transit sources
              </a>{" "}
              and OpenStreetMap.
            </p>
          )}
          <SearchRecord runs={data.agent_runs} />
        </div>
        <div ref={mapColumn} className={`scroll-my-3 lg:sticky lg:top-4 ${view === "map" ? "" : "hidden lg:block"}`}>
          <ErrorBoundary fallback={<MapPlaceholder text="The map didn’t load. The list has every home." />}>
            <Suspense fallback={<MapPlaceholder text="Loading the map…" />}>
              <MapPanel
                campus={data.campus}
                results={all}
                selectedId={selectedId}
                onSelect={selectFromMap}
              />
            </Suspense>
          </ErrorBoundary>
          {selected && view === "map" && (
            <MapSelection
              result={selected}
              onDetails={() => {
                setView("list");
                // The list is hidden until this click has rendered.
                requestAnimationFrame(() => cards.current.get(selected.listing.id)?.scrollIntoView());
              }}
            />
          )}
        </div>
      </div>

      {compared.length > 0 && (
        <section
          aria-label="Comparison"
          className="sticky bottom-3 z-10 mt-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-ink px-5 py-3 text-white shadow-lg"
        >
          <p role="status">
            {compared.length} of {MAX_COMPARED} homes selected
            {compared.length === 1 && ". Pick another to compare."}
          </p>
          <div className="flex gap-3">
            <button
              type="button"
              className="min-h-11 rounded px-2 font-semibold underline focus-visible:outline-white"
              onClick={() => setComparedIds([])}
            >
              Clear
            </button>
            <button
              type="button"
              className="min-h-11 rounded-lg bg-white px-5 font-semibold text-ink focus-visible:outline-white disabled:opacity-50"
              disabled={compared.length < 2}
              onClick={() => setComparing(true)}
            >
              Compare
            </button>
          </div>
        </section>
      )}
      {comparing && compared.length > 0 && (
        <CompareDialog
          results={compared}
          onClose={() => setComparing(false)}
          onRemove={(id) => {
            setComparedIds(comparedIds.filter((x) => x !== id));
            if (compared.length <= 2) setComparing(false);
          }}
        />
      )}
    </>
  );
}

/** One line that never lets an unverified home sound confirmed. */
function summarize(data: SearchResponse, kind: string): string {
  const [fits, provisional, unknown] = [data.matches, data.provisional, data.incomplete].map((x) => x.length) as [number, number, number];
  const homes = (n: number) => plural(n, `${kind} home`, `${kind} homes`);
  const parts = [
    fits > 0 && plural(fits, `${kind} home fits`, `${kind} homes fit`),
    provisional > 0 &&
      (fits > 0
        ? `${provisional} more on rent and commute only`
        : `${plural(provisional, `${kind} home fits`, `${kind} homes fit`)} on rent and commute`),
    unknown > 0 &&
      (fits + provisional > 0
        ? `${unknown} more ${unknown === 1 ? "has" : "have"} missing information`
        : `${homes(unknown)} might fit`),
  ].filter(Boolean);
  return `${fits === 0 ? "No confirmed fits. " : ""}${parts.join(", ")}`;
}

/** Phones only: the home picked on the map, short enough to fit under it. */
function MapSelection({ result, onDetails }: { result: SearchResult; onDetails: () => void }) {
  const { listing, commute, budget } = result;
  return (
    <section
      aria-label="Selected home"
      className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-forest bg-card p-4 lg:hidden"
    >
      <div className="min-w-0">
        <h3 className="font-bold leading-snug">{listing.title}</h3>
        <p className="text-sm">
          {money(budget.known_recurring_cost_cents)} / month ·{" "}
          {commute.estimated_minutes === null
            ? "commute unknown"
            : `${commute.estimated_minutes} min ${tripLabel(commute)}`}
        </p>
      </div>
      <button type="button" className="btn-secondary shrink-0" onClick={onDetails}>
        Details
      </button>
    </section>
  );
}

/** Settings from the search page that the filter bar doesn't show. */
function ExtraFilters({ filters: f }: { filters: SearchPreferences }) {
  const parts = [
    f.move_in_date && `Move in by ${calendarDate(f.move_in_date)}`,
    f.min_bedrooms && `${f.min_bedrooms} or more bedrooms`,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return <p className="mt-2 text-sm text-muted">Also applied: {parts.join(" · ")}</p>;
}

function ResultSection(props: {
  title: string;
  intro: string;
  results: SearchResult[];
  render: (result: SearchResult) => ReactNode;
  shown: number;
  /** Always on the page, even past the ones shown, so the map can lead to it. */
  selectedId: string | null;
  onMore: () => void;
}) {
  if (props.results.length === 0) return null;
  const visible = props.results.filter(
    (r, i) => i < props.shown || r.listing.id === props.selectedId,
  );
  return (
    <section className="mb-8">
      <h2 className="text-2xl font-bold">{props.title}</h2>
      <p className="text-muted">{props.intro}</p>
      <ul className="mt-4 grid gap-4">
        {visible.map((r) => (
          <li key={r.listing.id}>{props.render(r)}</li>
        ))}
      </ul>
      {props.results.length > visible.length && (
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <button type="button" className="btn-secondary" onClick={props.onMore}>
            Show more
          </button>
          <p className="text-sm text-muted">
            Showing {visible.length} of {props.results.length}. The map shows them all.
          </p>
        </div>
      )}
    </section>
  );
}

const EXCLUDED_LABEL: Record<ExclusionReason, string> = {
  unavailable: "no longer available",
  housing_type: "a different housing type",
  bedrooms: "too few bedrooms",
  over_budget: "over your budget",
  over_commute: "too long a commute",
  available_too_late: "available after your move-in date",
};

function Excluded({ counts }: { counts: SearchResponse["excluded"] }) {
  const entries = Object.entries(counts) as [ExclusionReason, number][];
  if (entries.length === 0) return null;
  const total = entries.reduce((sum, [, n]) => sum + n, 0);
  return (
    <section className="mt-8 border-t border-line pt-5">
      <h2 className="text-lg font-bold">{plural(total, "home", "homes")} ruled out</h2>
      <ul className="mt-1 text-muted">
        {entries.map(([reason, n]) => (
          <li key={reason}>
            {n} {EXCLUDED_LABEL[reason]}
          </li>
        ))}
      </ul>
      {entries.length > 1 && (
        <p className="mt-1 text-sm text-muted">Each home is counted once, under the first limit it missed.</p>
      )}
    </section>
  );
}

/** What is happening right now, as the agents reported it. */
const working = (runs: AgentRun[]) =>
  runs.filter((r) => r.status === "running").map((r) => r.summary).join(" · ");

function LoadingResults({ runs }: { runs: AgentRun[] }) {
  return (
    // Tall enough to keep the footer off screen, so it doesn’t jump when the homes arrive.
    <div className="min-h-dvh">
      <PageHeading>Searching for homes…</PageHeading>
      <p role="status" className="sr-only">
        Loading results. {working(runs)}
      </p>
      <section
        aria-label="Search progress"
        className="mt-8 max-w-xl rounded-2xl border border-line bg-card p-5"
      >
        <AgentActivity runs={runs} />
      </section>
    </div>
  );
}

function Notice(props: { title: string; alert?: boolean; children: ReactNode }) {
  return (
    <div role={props.alert ? "alert" : undefined} className="max-w-2xl">
      <PageHeading>{props.title}</PageHeading>
      <div className="mt-3 text-lg">{props.children}</div>
    </div>
  );
}

const SAVE_MESSAGE = {
  saved: "Saved in this browser.",
  removed: "Removed from your saved homes.",
  full: `You can save up to ${MAX_SAVED} homes. Remove one first.`,
  blocked: "Your browser blocked saving, so this is kept only until you close the page.",
};

async function copyAddress(): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(window.location.href);
    return true;
  } catch {
    return false;
  }
}

/** A short message that goes away by itself. Always in the page, so screen readers announce it. */
function Toast({ message, onDone }: { message: string; onDone: () => void }) {
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => done.current(), 6000);
    return () => clearTimeout(timer);
  }, [message]);
  return (
    <div role="status" aria-label="Message" className="pointer-events-none fixed inset-x-4 top-4 z-30 flex justify-center">
      {message && <p className="rounded-xl bg-ink px-5 py-3 font-semibold text-white shadow-lg">{message}</p>}
    </div>
  );
}

function MapPlaceholder({ text }: { text: string }) {
  return (
    <div className="flex h-[45dvh] min-h-64 items-center justify-center rounded-2xl border border-line bg-mist p-4 text-center text-muted lg:h-[calc(100vh-11rem)] lg:max-h-[44rem]">
      {text}
    </div>
  );
}
