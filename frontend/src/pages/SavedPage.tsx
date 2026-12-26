import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { HomeDrawing } from "../components/Buildings";
import { LimitLine, PageHeading, SourceLabel } from "../components/ui";
import { lookupListings } from "../lib/api";
import { HOUSING_LABEL, checkedDate, localDate, money, plural } from "../lib/format";
import { toPreferences } from "../lib/preferences";
import { removeSaved, savedHomes, type SavedHome } from "../lib/saved";
import { useStore } from "../lib/storage";
import type { HousingType, Listing, SourceKind } from "../types/api";

type Check =
  | { status: "checking" }
  | { status: "failed" }
  | { status: "done"; current: Map<string, Listing> };

export function SavedPage({ mode }: { mode: SourceKind | null }) {
  const homes = useStore(savedHomes);
  const [check, setCheck] = useState<Check>({ status: "checking" });
  const [confirming, setConfirming] = useState(false);
  const heading = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.title = "Saved homes | CampusNest";
  }, []);

  // Once per visit. Asks our own server only, so it never uses up a listing request.
  useEffect(() => {
    if (!mode) return;
    const ids = savedHomes.get().filter((h) => h.source_kind === mode).map((h) => h.id);
    if (ids.length === 0) return;
    const controller = new AbortController();
    setCheck({ status: "checking" });
    lookupListings(ids, controller.signal).then(
      ({ listings }) => {
        if (!controller.signal.aborted)
          setCheck({ status: "done", current: new Map(listings.map((l) => [l.id, l])) });
      },
      () => {
        if (!controller.signal.aborted) setCheck({ status: "failed" });
      },
    );
    return () => controller.abort();
  }, [mode]);

  // The button that had focus is gone after a removal.
  const refocus = () => heading.current?.querySelector("h1")?.focus();

  return (
    <div className="page">
      <div ref={heading}>
        <PageHeading>Saved homes</PageHeading>
      </div>
      <p role="status" className="mt-1 text-muted">
        {homes.length > 0
          ? `${plural(homes.length, "home", "homes")}, kept in this browser only. Details are from when you saved them.`
          : "Nothing saved yet. Homes you save are kept in this browser only."}
      </p>
      {homes.length === 0 ? (
        <Link to="/" className="btn-primary mt-6">
          Find homes
        </Link>
      ) : (
        <>
          <ul className="mt-6 border-t border-line">
            {homes.map((home) => (
              <li key={home.id}>
                <Saved
                  home={home}
                  mode={mode}
                  check={check}
                  onRemove={() => {
                    removeSaved(home.id);
                    refocus();
                  }}
                />
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            {confirming ? (
              <>
                <p className="font-semibold">Remove all saved homes?</p>
                <button
                  type="button"
                  className="btn-primary"
                  autoFocus
                  onClick={() => {
                    savedHomes.set([]);
                    setConfirming(false);
                    refocus();
                  }}
                >
                  Remove all
                </button>
                <button type="button" className="btn-secondary" onClick={() => setConfirming(false)}>
                  Keep them
                </button>
              </>
            ) : (
              <button type="button" className="btn-secondary" onClick={() => setConfirming(true)}>
                Remove all…
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

interface SavedProps {
  home: SavedHome;
  mode: SourceKind | null;
  check: Check;
  onRemove: () => void;
}

function Saved({ home, mode, check, onRemove }: SavedProps) {
  const limits = toPreferences(new URLSearchParams(home.search));
  return (
    <article
      aria-labelledby={`saved-${home.id}`}
      className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-4 gap-y-3 border-b border-line py-6 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-x-6 lg:grid-cols-[11rem_minmax(0,1fr)_18rem]"
    >
      <div aria-hidden="true" className="aspect-square self-start overflow-hidden rounded-control sm:row-span-2 sm:aspect-[4/3] lg:row-span-1">
        <HomeDrawing type={typeOf(home.housing)} seed={home.id} />
      </div>
      <div className="min-w-0">
        <p className="figure text-[1.625rem] leading-none">
          {money(home.cost_cents)}
          <span className="text-base font-normal tracking-normal text-muted"> / month</span>
        </p>
        <h2 id={`saved-${home.id}`} className="mt-2.5 text-[1.0625rem] leading-snug font-semibold">
          {home.title}
        </h2>
        <p className="note">
          {home.housing} · {home.area}
        </p>
        <p className="mt-1.5">
          <SourceLabel kind={home.source_kind} name={home.source_name} live="From RentCast" />
        </p>
      </div>
      <div className="col-span-full grid content-start gap-3 sm:col-span-1 sm:col-start-2 sm:grid-cols-2 lg:col-start-3 lg:row-start-1 lg:grid-cols-1">
        <div>
          <p className="text-[0.9375rem] font-semibold">
            {home.minutes === null ? "Commute unknown" : `${home.minutes} min ${home.trip}`}
          </p>
          {limits && <LimitLine used={home.minutes} of={limits.max_commute_minutes} limit={`${limits.max_commute_minutes} min`} />}
          <p className="note leading-snug">to {home.campus}</p>
        </div>
        <p className="note leading-snug">{home.cost_note}</p>
      </div>
      <div className="col-span-full sm:col-start-2">
        <p>
          Saved {localDate(home.saved_at)}. <Now home={home} mode={mode} check={check} />
        </p>
        <div className="-mb-2 flex flex-wrap items-center gap-x-5">
          <Link className={ACTION} to={`/results?${home.search}`}>
            Open its search<span className="sr-only"> for {home.title}</span>
          </Link>
          {home.source_url && (
            <a className={ACTION} href={home.source_url} target="_blank" rel="noopener noreferrer nofollow">
              View original on {new URL(home.source_url).hostname}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
          <button type="button" className={ACTION} onClick={onRemove}>
            Remove<span className="sr-only"> {home.title}</span>
          </button>
        </div>
      </div>
    </article>
  );
}

/** Saved homes keep the type as words. Anything unrecognized gets the plain house. */
const typeOf = (label: string): HousingType =>
  (Object.keys(HOUSING_LABEL) as HousingType[]).find((t) => HOUSING_LABEL[t] === label) ?? "entire_home";

const ACTION = "link text-[0.9375rem] wrap-anywhere";

/** What we know about it today, without guessing why something changed. */
function Now({ home, mode, check }: Omit<SavedProps, "onRemove">) {
  if (mode && mode !== home.source_kind)
    return <>This site now shows listings from another source, so we can’t check this one.</>;
  if (check.status === "failed") return <>We couldn’t check it just now.</>;
  if (!mode || check.status === "checking") return <>Checking whether it’s still listed…</>;
  const now = check.current.get(home.id);
  if (!now || now.listing_status === "unavailable")
    return (
      <strong>
        {now
          ? "The source now says it’s no longer available."
          : "It’s no longer in our listings, so it may be taken."}
      </strong>
    );
  const changed = now.monthly_rent_cents !== home.monthly_rent_cents;
  return (
    <>
      {home.source_kind === "demo"
        ? "Still in the demo data."
        : `Still in our listings, last ${home.source_kind === "rentcast" ? "seen" : "checked"} ${checkedDate(now)}.`}
      {changed && (
        <strong>
          {" "}
          Rent was {money(home.monthly_rent_cents)} and is now {money(now.monthly_rent_cents)} a month.
        </strong>
      )}
    </>
  );
}
