import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { SearchProgress, SearchRecord, working } from "../components/AgentActivity";
import { Assistant } from "../components/Assistant";
import { CompareDialog } from "../components/CompareDialog";
import { DetailsDialog } from "../components/DetailsDialog";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { FilterBar } from "../components/FilterBar";
import { ListingCard } from "../components/ListingCard";
import { MoreListings } from "../components/MoreListings";
import { PageHeading } from "../components/ui";
import { useHousingSearch } from "../hooks/useHousingSearch";
import { CAMPUSES } from "../lib/campuses";
import { conversation } from "../lib/conversation";
import { calendarDate, localDate, campusLabel, money, plural, tripLabel } from "../lib/format";
import { asStated, toFormValues, toPreferences, toSearchParams, withStated, type FormValues } from "../lib/preferences";
import { MAX_SAVED, rememberSearch, savedHomes, toggleSaved } from "../lib/saved";
import { SORTS, sortResults, type SortKey } from "../lib/sort";
import { useStore } from "../lib/storage";
import { describeResults, tradeoffs } from "../lib/tradeoffs";
import type {
  AgentRun,
  AssistantReply,
  ExclusionReason,
  SearchPreferences,
  SearchResponse,
  SearchResult,
} from "../types/api";

// The map library is a third of the code, and the list is useful without it.
const MapPanel = lazy(() => import("../components/MapPanel").then((m) => ({ default: m.MapPanel })));

export function ResultsPage({ aiEnabled = false }: { aiEnabled?: boolean | null }) {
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
      onCampus={(id, values) => setParams(toSearchParams(id, values))}
      aiEnabled={aiEnabled}
    />
  );
}

interface FilterProps {
  editUrl: string;
  filters: FormValues;
  onFilter: (values: FormValues) => void;
  onCampus: (id: string, values: FormValues) => void;
  aiEnabled: boolean | null;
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

  const failure =
    state.status === "error"
      ? state.message
      : state.status === "ready" && state.data.coverage === "unknown"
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
  return (
    <>
      {/* Stays put while homes load, so a filter being changed isn't interrupted. */}
      {(state.status === "loading" || state.data.coverage !== "none") && (
        <FilterBar values={rest.filters} onChange={rest.onFilter} />
      )}
      {state.status === "loading" ? (
        <LoadingResults runs={runs} campusId={preferences.campus_id} />
      ) : (
        <LoadedResults data={state.data} refreshing={state.refreshing} runs={runs} {...rest} />
      )}
    </>
  );
}

const MAX_COMPARED = 3;
const SPLIT = "lg:grid lg:grid-cols-[minmax(0,57%)_minmax(0,1fr)] lg:items-start";
const MAP_COLUMN =
  "h-[calc(100dvh-var(--filters))] scroll-mt-(--filters) lg:top-(--filters) lg:border-l lg:border-line";
const PAGE = 20;

function LoadedResults({
  data,
  refreshing,
  runs,
  editUrl,
  filters,
  onFilter,
  onCampus,
  aiEnabled,
}: FilterProps & { data: SearchResponse; refreshing: boolean; runs: AgentRun[] }) {
  const [sort, setSort] = useState<SortKey>("match");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [comparedIds, setComparedIds] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);
  const [view, setView] = useState<"list" | "map">("list"); // phones only; wide screens show both
  const [shown, setShown] = useState(PAGE); // cards per section
  const saved = useStore(savedHomes);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [message, setMessage] = useState(""); // the result of saving or copying
  const mapColumn = useRef<HTMLDivElement>(null);
  const cards = useRef(new Map<string, HTMLElement>());

  const demo = data.source_mode === "demo";
  const live = data.source_mode === "rentcast";
  const kind = demo ? "demo" : live ? "listed" : "imported";
  const all = useMemo(() => [...data.matches, ...data.provisional, ...data.incomplete], [data]);
  const selected = all.find((r) => r.listing.id === selectedId);
  const detailed = all.find((r) => r.listing.id === detailsId);
  // Homes that no longer pass the filters drop out of the comparison.
  const compared = comparedIds.flatMap((id) => all.find((r) => r.listing.id === id) ?? []);
  const routedBy = all.find((r) => r.commute.method === "routing_service")?.commute.provider;

  const routed = all.filter((r) => r.commute.method === "routing_service");
  // Nobody has compared the schedules here with the local bus map.
  const uncheckedTransit =
    data.filters.travel_mode === "transit" && routed.length > 0 && data.campus.local_transit_data === null;
  const noTransit =
    data.filters.travel_mode === "transit" &&
    routed.length > 0 &&
    (data.campus.local_transit_data === false ||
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

  // In the order on screen, so "the best three" are the ones the student sees first.
  const ranked = [...matches, ...provisional, ...incomplete];
  function compareTop(count: number) {
    const top = ranked.slice(0, count);
    setComparedIds(top.map((r) => r.listing.id));
    if (top.length > 1) setComparing(true);
    return top;
  }

  // The conversation asked for these results, so it says what they are.
  useEffect(() => {
    if (refreshing || !conversation.get().awaitingResults) return;
    conversation.update({ awaitingResults: false });
    conversation.say("app", describeResults(data));
  }, [data, refreshing]);

  function follow(reply: AssistantReply) {
    const next = withStated(filters, reply.settings);
    if (reply.sort) setSort(reply.sort === "cost" ? "cost-asc" : "commute");
    if (reply.action === "ask" && !reply.settings.campus_id) return;
    if (reply.action === "search") {
      const id = reply.settings.campus_id ?? data.campus.id;
      const same = String(toSearchParams(id, next)) === String(toSearchParams(data.campus.id, filters));
      if (same) {
        // Only the order changed, so there's nothing to wait for.
        conversation.say("app", tradeoffs(all));
        return;
      }
      conversation.update({ awaitingResults: true });
      if (id === data.campus.id) onFilter(next);
      else onCampus(id, next);
    } else if (reply.action === "compare") {
      const top = compareTop(reply.compare ?? MAX_COMPARED);
      conversation.say("app", top.length > 1 ? tradeoffs(top) : ["There aren’t two homes to compare yet."]);
    } else if (reply.action === "explain") {
      conversation.say("app", describeResults(data));
    }
  }
  const assistant = (
    <Assistant settings={asStated(data.filters)} searched aiEnabled={aiEnabled} onReply={follow} />
  );

  // Bring the whole map on screen, with the chosen home's summary on phones.
  useEffect(() => {
    if (view === "map") mapColumn.current?.scrollIntoView({ block: "nearest" });
  }, [selectedId, view]);

  if (data.coverage === "none") {
    return (
      <Notice title={`No listings for ${campusLabel(data.campus)} yet`}>
        <p>
          {demo
            ? "We know this campus, but this demo has no homes near it. Changing your budget or commute won’t help. Demo homes are made up, and only near NYU Tandon, NYU Washington Square, Northeastern Boston, UConn Storrs, UConn Hartford, UC San Diego and USC."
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
        <div className="mt-10">
          <MoreListings campus={data.campus} filters={data.filters} />
        </div>
      </Notice>
    );
  }

  const save = (result: SearchResult) =>
    setMessage(
      SAVE_MESSAGE[toggleSaved(result, data.campus, String(toSearchParams(data.campus.id, filters)))],
    );
  const compare = (id: string, checked: boolean) =>
    setComparedIds(
      checked ? [...compared.map((r) => r.listing.id), id] : comparedIds.filter((x) => x !== id),
    );
  const showOnMap = (id: string) => {
    setSelectedId(id);
    setView("map");
  };

  const card = (result: SearchResult) => {
    const id = result.listing.id;
    return (
      <ListingCard
        result={result}
        filters={data.filters}
        selected={id === selectedId}
        onShowOnMap={() => showOnMap(id)}
        onDetails={() => setDetailsId(id)}
        compared={compared.includes(result)}
        compareFull={compared.length >= MAX_COMPARED}
        saved={saved.some((h) => h.id === id)}
        onSave={() => save(result)}
        onCompare={(checked) => compare(id, checked)}
        ref={(element) => {
          if (element) cards.current.set(id, element);
          return () => void cards.current.delete(id);
        }}
      />
    );
  };

  return (
    <>
      <Toast message={message} onDone={() => setMessage("")} />

      <div className={SPLIT}>
        <div className="min-w-0">
          <header className="px-4 pt-5 pb-3 sm:px-6 sm:pt-6">
            <CampusPhoto id={data.campus.id} />
            <PageHeading>Homes near {campusLabel(data.campus)}</PageHeading>
            <ExtraFilters filters={data.filters} onAnyArea={() => onFilter({ ...filters, area: "" })} />
            <div className="mt-1 flex flex-wrap items-center gap-x-5 text-[0.9375rem]">
              <Link to={editUrl} className="link">
                Edit search
              </Link>
              <button
                type="button"
                className="link"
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
            </div>

            <div className={`mt-3 sm:clear-right ${view === "map" ? "hidden lg:block" : ""}`}>{assistant}</div>

            {data.errors.length > 0 && (
              <p role="alert" className="caution mt-3">
                <strong>Some information may be missing.</strong>{" "}
                {data.errors.map((e) => e.message).join(" ")}
              </p>
            )}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-line pt-3 sm:clear-right">
              {/* With nothing found, the heading below says so. This stays for screen readers. */}
              <p
                role="status"
                className={all.length === 0 && !refreshing && view === "list" ? "sr-only" : "font-semibold"}
              >
                {refreshing
                  ? `Updating results… ${working(runs)}`
                  : all.length === 0
                    ? `No ${kind} homes fit these filters`
                    : summarize(data, kind)}
              </p>
              {all.length > 0 && (
                <div className={`flex-wrap items-center gap-x-5 gap-y-1 ${view === "map" ? "hidden lg:flex" : "flex"}`}>
                {all.length > 1 && (
                  <button type="button" className="link text-[0.9375rem]" onClick={() => compareTop(MAX_COMPARED)}>
                    Compare top {Math.min(all.length, MAX_COMPARED)}
                  </button>
                )}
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
                </div>
              )}
            </div>
          </header>

        <div
          aria-busy={refreshing}
          className={`animate-rise transition-opacity ${refreshing ? "opacity-60" : ""} ${view === "list" ? "" : "hidden lg:block"}`}
        >
          {noTransit && (
            <section className="mx-4 mb-6 rounded-panel bg-mist p-4 sm:mx-6">
              <h2 className="font-semibold">{data.campus.local_transit_data ? "No public transit routes found" : "Local bus times aren’t available here"}</h2>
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
          {uncheckedTransit && (
            <p className="note mx-4 mb-4 max-w-[42rem] sm:mx-6">
              We haven’t checked how complete {routedBy}’s bus schedules are here. A trip over your limit is shown as
              unknown, because a bus it doesn’t know about may be quicker.
            </p>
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
            <section className="px-4 py-6 sm:px-6">
              <h2 className="heading">No {kind} homes fit this search</h2>
              <p className="mt-2">
                {EXCLUDED_ADVICE[biggest(data.excluded) ?? "unavailable"] ??
                  "Try raising a limit above or choosing a different housing type."}
              </p>
            </section>
          )}
          <div className="px-4 pt-6 pb-10 sm:px-6">
          <div className="mb-8">
            <MoreListings campus={data.campus} filters={data.filters} />
          </div>
          <Excluded counts={data.excluded} />
          <p className="note mt-4">
            {data.source_fetched_at &&
              `Requested from RentCast on ${localDate(data.source_fetched_at)}. `}
            {data.source_last_updated &&
              `${demo ? "Demo data written" : live ? "Newest listing last seen active" : "Newest listing checked"} ${(live ? localDate : calendarDate)(data.source_last_updated)}.`}
            {data.duplicates_removed > 0 &&
              ` ${plural(data.duplicates_removed, "duplicate listing was", "duplicate listings were")} removed.`}
            {data.notes.map((note) => ` ${note}`)}
          </p>
          {routedBy && (
            <p className="note mt-1">
              Travel times are estimates from {routedBy} using{" "}
              <a className="underline" href="https://transitous.org/sources/">
                these transit sources
              </a>{" "}
              and OpenStreetMap.
            </p>
          )}
          <SearchRecord runs={data.agent_runs} />
          </div>
        </div>
        </div>
        <div
          ref={mapColumn}
          className={`${MAP_COLUMN} ${view === "map" ? "relative lg:sticky" : "hidden lg:sticky lg:block"}`}
        >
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
              raised={compared.length > 0}
              onDetails={() => setDetailsId(selected.listing.id)}
            />
          )}
        </div>
      </div>

      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center gap-3 *:pointer-events-auto lg:right-[43%]">
        <div
          role="group"
          aria-label="View"
          className={`flex overflow-clip rounded-control border border-ink bg-card shadow-float lg:hidden ${compared.length > 0 ? "" : "mb-4"}`}
        >
          {(["list", "map"] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className="min-h-11 w-24 font-semibold focus-visible:-outline-offset-4 aria-pressed:bg-ink aria-pressed:text-white aria-pressed:focus-visible:outline-white"
            >
              {v === "list" ? "List" : "Map"}
            </button>
          ))}
        </div>
        {compared.length > 0 && (
          <section
            aria-label="Comparison"
            className="flex w-full animate-rise flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-ink px-4 py-2.5 text-white sm:px-6"
          >
            <p role="status" className="text-[0.9375rem]">
              {compared.length} of {MAX_COMPARED} homes selected
              {compared.length === 1 && ". Pick another to compare."}
            </p>
            <div className="ml-auto flex gap-4">
              <button
                type="button"
                className="min-h-11 rounded-control px-1 font-semibold underline underline-offset-4 focus-visible:outline-white"
                onClick={() => setComparedIds([])}
              >
                Clear
              </button>
              <button
                type="button"
                className="min-h-11 rounded-control bg-card px-6 font-semibold text-ink focus-visible:outline-white disabled:opacity-50"
                disabled={compared.length < 2}
                onClick={() => setComparing(true)}
              >
                Compare
              </button>
            </div>
          </section>
        )}
      </div>
      {detailed && (
        <DetailsDialog
          result={detailed}
          campus={data.campus}
          filters={data.filters}
          saved={saved.some((h) => h.id === detailed.listing.id)}
          onSave={() => save(detailed)}
          compared={compared.includes(detailed)}
          compareFull={compared.length >= MAX_COMPARED}
          onCompare={(checked) => compare(detailed.listing.id, checked)}
          onShowOnMap={() => {
            setDetailsId(null);
            showOnMap(detailed.listing.id);
          }}
          onClose={() => setDetailsId(null)}
        />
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

/** Sets the place. Its label keeps it from being taken for a photo of a home. */
function CampusPhoto({ id }: { id: string }) {
  const photo = CAMPUSES.find((c) => c.id === id)?.photo;
  if (!photo) return null;
  return (
    <figure className="float-right mb-4 ml-6 hidden w-56 sm:block">
      <img src={photo.small} alt="" className="aspect-[3/2] w-full rounded-control object-cover" />
      <figcaption className="mt-1.5 text-xs text-muted">Campus area: {photo.shows}</figcaption>
    </figure>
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
function MapSelection({ result, raised, onDetails }: { result: SearchResult; raised: boolean; onDetails: () => void }) {
  const { listing, commute, budget } = result;
  return (
    <section
      aria-label="Selected home"
      className={`absolute inset-x-3 z-10 flex animate-rise items-center justify-between gap-3 rounded-panel bg-card p-4 shadow-float lg:hidden ${raised ? "bottom-34" : "bottom-19"}`}
    >
      <div className="min-w-0">
        <h2 className="font-semibold leading-snug">{listing.title}</h2>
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
function ExtraFilters({ filters: f, onAnyArea }: { filters: SearchPreferences; onAnyArea: () => void }) {
  const parts = [
    f.roommates > 0 &&
      `${plural(f.roommates, "roommate", "roommates")}, ${f.bedroom === "own" ? "a bedroom each" : "two can share a bedroom"}`,
    f.area && `Only in ${f.area}`,
    f.move_in_date && `Move in by ${calendarDate(f.move_in_date)}`,
    f.min_bedrooms && `${f.min_bedrooms} or more bedrooms`,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <p className="note mt-1">
      Also applied: {parts.join(" · ")}
      {f.area && (
        <button type="button" className="link ml-3 text-sm" onClick={onAnyArea}>
          Any area
        </button>
      )}
    </p>
  );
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
    <section className="border-t border-line first:border-t-0">
      <div className="bg-paper px-4 pt-5 pb-1 sm:px-6">
        <h2 className="heading">{props.title}</h2>
        <p className="note max-w-[42rem]">{props.intro}</p>
      </div>
      <ul>
        {visible.map((r) => (
          <li key={r.listing.id}>{props.render(r)}</li>
        ))}
      </ul>
      {props.results.length > visible.length && (
        <div className="flex flex-wrap items-center gap-4 px-4 py-5 sm:px-6">
          <button type="button" className="btn-secondary" onClick={props.onMore}>
            Show more
          </button>
          <p className="note">
            Showing {visible.length} of {props.results.length}. The map shows them all.
          </p>
        </div>
      )}
    </section>
  );
}

const EXCLUDED_LABEL: Record<ExclusionReason, string> = {
  unavailable: "no longer available",
  area: "outside the area you chose",
  housing_type: "a different housing type",
  bedrooms: "too few bedrooms",
  over_budget: "over your budget",
  over_commute: "too long a commute",
  available_too_late: "available after your move-in date",
};

/** What to change when nothing fits, by what ruled out the most homes. */
const EXCLUDED_ADVICE: Partial<Record<ExclusionReason, string>> = {
  area: "Most homes are outside the area you chose. Try any area.",
  bedrooms: "Most homes have too few bedrooms. Try fewer roommates, or let two share a bedroom.",
  over_budget: "Most homes cost more than your limit. Try a higher budget, or roommates to split a whole home with.",
  over_commute: "Most homes are further than your limit. Try a longer commute.",
};

const biggest = (counts: SearchResponse["excluded"]) =>
  (Object.entries(counts) as [ExclusionReason, number][]).sort((a, b) => b[1] - a[1])[0]?.[0];

function Excluded({ counts }: { counts: SearchResponse["excluded"] }) {
  const entries = Object.entries(counts) as [ExclusionReason, number][];
  if (entries.length === 0) return null;
  const total = entries.reduce((sum, [, n]) => sum + n, 0);
  return (
    <section>
      <h2 className="font-bold">{plural(total, "home", "homes")} ruled out</h2>
      <ul className="note mt-1">
        {entries.map(([reason, n]) => (
          <li key={reason}>
            {n} {EXCLUDED_LABEL[reason]}
          </li>
        ))}
      </ul>
      {entries.length > 1 && (
        <p className="note mt-1">Each home is counted once, under the first limit it missed.</p>
      )}
    </section>
  );
}

function LoadingResults({ runs, campusId }: { runs: AgentRun[]; campusId: string }) {
  return (
    // The same shape as the results, so the page doesn’t jump when the homes arrive.
      <div className={SPLIT}>
        <div className="min-h-dvh">
          <div className="px-4 pt-5 sm:px-6 sm:pt-6">
          <CampusPhoto id={campusId} />
          <PageHeading>Searching for homes…</PageHeading>
          <p role="status" className="sr-only">
            Loading results. {working(runs)}
          </p>
          <div className="mt-1">
            <SearchProgress runs={runs} />
          </div>
          <div aria-hidden="true" className="mt-6">
            {[0, 1, 2].map((n) => (
              <div key={n} className="flex animate-working gap-5 border-t border-line py-5">
                <div className="aspect-square w-24 rounded-control bg-line sm:aspect-[4/3] sm:w-44" />
                <div className="flex-1">
                  <div className="h-6 w-32 bg-line" />
                  <div className="mt-4 h-4 w-3/4 bg-line" />
                  <div className="mt-2 h-4 w-1/2 bg-line" />
                </div>
              </div>
            ))}
          </div>
          </div>
        </div>
        <div className={`${MAP_COLUMN} hidden bg-mist lg:sticky lg:block`} />
      </div>
  );
}

function Notice(props: { title: string; alert?: boolean; children: ReactNode }) {
  return (
    <div role={props.alert ? "alert" : undefined} className="page">
      <PageHeading>{props.title}</PageHeading>
      <div className="mt-3 max-w-2xl">{props.children}</div>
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
    <div role="status" aria-label="Message" className="pointer-events-none fixed inset-x-4 top-4 z-40 flex justify-center">
      {message && <p className="animate-rise rounded-control bg-ink px-4 py-3 font-semibold text-white shadow-float">{message}</p>}
    </div>
  );
}

function MapPlaceholder({ text }: { text: string }) {
  return (
    <div className="flex h-full items-center justify-center bg-mist p-4 text-center text-muted">
      {text}
    </div>
  );
}
