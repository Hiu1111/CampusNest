import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { PageHeading } from "../components/PageHeading";
import { lookupListings } from "../lib/api";
import { checkedDate, localDate, money, plural } from "../lib/format";
import { removeSaved, savedHomes, type SavedHome } from "../lib/saved";
import { useStore } from "../lib/storage";
import type { Listing, SourceKind } from "../types/api";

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
    <div className="mx-auto max-w-3xl">
      <div ref={heading}>
        <PageHeading>Saved homes</PageHeading>
      </div>
      <p role="status" className="mt-2 text-muted">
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
          <ul className="mt-6 grid gap-4">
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
  const demo = home.source_kind === "demo";
  return (
    <article aria-labelledby={`saved-${home.id}`} className="rounded-2xl border border-line bg-card p-4 sm:p-5">
      <p className="text-xs font-semibold">
        <span className={`rounded px-2 py-0.5 ${demo ? "bg-demo text-demo-ink" : "bg-mist text-forest"}`}>
          {demo ? "Demo — fictional data" : `From ${home.source_name}`}
        </span>
      </p>
      <h2 id={`saved-${home.id}`} className="mt-1 text-xl font-bold leading-snug">
        {home.title}
      </h2>
      <p className="text-sm text-muted">
        {home.housing} · {home.area}
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <p>
          <span className="font-display text-2xl font-bold tabular-nums">{money(home.cost_cents)}</span>
          <span className="text-muted"> / month</span>
          <span className="block text-sm text-muted">{home.cost_note}</span>
        </p>
        <p>
          <span className="font-display text-2xl font-bold tabular-nums">
            {home.minutes === null ? "Commute unknown" : home.minutes}
          </span>
          {home.minutes !== null && <span className="text-muted"> min {home.trip}</span>}
          <span className="block text-sm text-muted">to {home.campus}</span>
        </p>
      </div>
      <p className="mt-3 rounded-lg bg-mist px-3 py-2 text-sm">
        Saved {localDate(home.saved_at)}. <Now home={home} mode={mode} check={check} />
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-6">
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
    </article>
  );
}

const ACTION = "inline-flex min-h-11 items-center rounded font-semibold text-forest underline wrap-anywhere";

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
