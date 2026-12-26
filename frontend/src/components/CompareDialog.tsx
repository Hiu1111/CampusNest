import { useEffect, useRef, type ReactNode } from "react";
import { PERIOD_LABEL, calendarDate, checkedDate, commuteNote, housingLabel, money, tripLabel } from "../lib/format";
import type { SearchResult } from "../types/api";
import { HomeDrawing } from "./Buildings";

interface Props {
  results: SearchResult[];
  onClose: () => void;
  onRemove: (id: string) => void;
}

const UNKNOWN = <span className="italic text-muted">Not stated</span>;
const monthly = (cents: number | null) => (cents === null ? UNKNOWN : `${money(cents)} / month`);

interface Row {
  label: string;
  render: (r: SearchResult) => ReactNode;
  /** The lowest is marked, but only when every home's number is known and they differ. */
  best?: { word: string; value: (r: SearchResult) => number | null };
}

const ROWS: Record<string, Row> = {
  score: {
    label: "Match score",
    render: (r) =>
      r.score === null ? (
        <span className="italic text-muted">Not scored, information missing</span>
      ) : (
        <>
          <strong>{Math.round(r.score)}/100</strong>
          {r.match_status === "provisional" && <Small>Provisional, some details unverified</Small>}
        </>
      ),
  },
  rent: {
    label: "Rent",
    render: ({ listing: l }) => (
      <>
        {monthly(l.monthly_rent_cents)}
        {l.rent_period !== "month" && (
          <Small>
            From {money(l.rent_cents)} per {PERIOD_LABEL[l.rent_period]}
          </Small>
        )}
      </>
    ),
  },
  fees: { label: "Required fees", render: (r) => monthly(r.listing.mandatory_monthly_fees_cents) },
  utilities: {
    label: "Utilities",
    render: ({ listing: l }) => (l.utilities_cents === 0 ? "Included" : monthly(l.utilities_cents)),
  },
  total: {
    label: "Known monthly total",
    best: {
      word: "Lowest",
      value: ({ budget: b }) => (b.unknown_recurring_items.length > 0 ? null : b.total_known_monthly_cents),
    },
    render: ({ budget: b }) => (
      <>
        <strong>{monthly(b.total_known_monthly_cents)}</strong>
        {b.unknown_recurring_items.length > 0 && (
          <Small>
            Plus unknown{" "}
            {b.unknown_recurring_items
              .map((i) => (i === "utilities" ? "utilities" : "required fees"))
              .join(" and ")}
          </Small>
        )}
      </>
    ),
  },
  once: {
    label: "One-time costs",
    render: ({ budget: b }) =>
      b.one_time_costs_cents === null ? UNKNOWN : money(b.one_time_costs_cents),
  },
  commute: {
    label: "Commute",
    best: { word: "Shortest", value: (r) => r.commute.estimated_minutes },
    render: ({ commute: c }) => (
      <>
        {c.estimated_minutes === null ? (
          <span className="italic text-muted">Unknown</span>
        ) : (
          `${c.estimated_minutes} min ${tripLabel(c)}`
        )}
        <Small>{commuteNote(c)}</Small>
      </>
    ),
  },
  type: { label: "Housing type", render: (r) => housingLabel(r.listing) },
  covers: {
    label: "Rent covers",
    render: ({ listing: l }) =>
      ({ per_person: "One person’s share", whole_unit: "The entire home", unknown: "The entire home or one room" })[l.rent_scope],
  },
  bedrooms: {
    label: "Bedrooms",
    render: ({ listing: l }) =>
      l.bedrooms === null ? UNKNOWN : l.bedrooms === 0 ? "Studio" : l.bedrooms,
  },
  available: {
    label: "Available from",
    render: ({ listing: l }) => (l.available_from ? calendarDate(l.available_from) : UNKNOWN),
  },
  source: {
    label: "Source",
    render: ({ listing: l, warnings }) => (
      <>
        {l.source_kind === "demo" ? "Demo — fictional data" : l.source_name}
        {l.source_kind !== "demo" && <Small>
            {l.source_kind === "rentcast" ? "Last seen active" : "Checked"} {checkedDate(l)}
          </Small>}
        {warnings.includes("stale_source") && (
          <span className="mt-1 block bg-demo px-2 py-0.5 text-demo-ink">
            May be out of date
          </span>
        )}
        {l.source_kind !== "demo" && !l.source_url && <Small>No link to the original listing</Small>}
        {l.source_url && (
          <a
            href={l.source_url}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="mt-1 inline-block font-semibold text-forest underline underline-offset-4"
          >
            View original<span className="sr-only"> for {l.title} (opens in a new tab)</span>
          </a>
        )}
      </>
    ),
  },
};

const GROUPS: { title: string; rows: Row[] }[] = [
  { title: "Overall", rows: [ROWS.score!] },
  { title: "Cost", rows: [ROWS.rent!, ROWS.fees!, ROWS.utilities!, ROWS.total!, ROWS.once!] },
  { title: "Trip to campus", rows: [ROWS.commute!] },
  { title: "The home", rows: [ROWS.type!, ROWS.covers!, ROWS.bedrooms!, ROWS.available!] },
  { title: "Where this came from", rows: [ROWS.source!] },
];

export function CompareDialog({ results, onClose, onRemove }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal(); // traps focus, and Escape closes it
    return () => dialog.close();
  }, []);

  const columns = { gridTemplateColumns: `repeat(${results.length}, minmax(0, 1fr))` };
  return (
    <dialog
      ref={ref}
      aria-labelledby="compare-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none animate-rise bg-paper p-0 text-ink backdrop:bg-ink/50 sm:m-auto sm:h-auto sm:max-h-[92dvh] sm:w-[min(68rem,94vw)] sm:rounded-panel sm:shadow-float"
    >
      <div className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-line bg-card px-4 py-2.5 sm:px-6">
        <h2 id="compare-title" className="heading">
          Compare homes
        </h2>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Close
        </button>
      </div>
      {/* On phones each detail's name sits above its values, so nothing scrolls sideways. The
          roles keep it a table for screen readers, which grid layout can undo. */}
      <table role="table" className="w-full border-collapse text-left text-[0.9375rem] max-sm:block sm:table-fixed">
        <thead role="rowgroup" className="max-sm:block">
          <tr role="row" className={ROW} style={columns}>
            <th role="columnheader" scope="col" className="max-sm:sr-only sm:w-44">
              <span className="sr-only">Detail</span>
            </th>
            {results.map(({ listing }) => (
              <th key={listing.id} role="columnheader" scope="col" className={`${CELL} pt-4 font-normal`}>
                <div aria-hidden="true" className="mb-3 aspect-[4/3] max-w-40 overflow-hidden rounded-control">
                  <HomeDrawing type={listing.housing_type} seed={listing.id} />
                </div>
                <span className="block leading-snug font-semibold wrap-anywhere">{listing.title}</span>
                <span className="note mt-0.5 block leading-snug">{listing.address_or_area}</span>
                <button type="button" className="link text-sm" onClick={() => onRemove(listing.id)}>
                  Remove <span className="sr-only">{listing.title}</span>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        {GROUPS.map((group) => (
          <tbody key={group.title} role="rowgroup" className="border-t-2 border-ink max-sm:block">
            {group.rows.map((row, i) => (
              <tr
                key={row.label}
                role="row"
                className={`${ROW} ${i > 0 ? "border-t border-line" : ""}`}
                style={columns}
              >
                <th
                  role="rowheader"
                  scope="row"
                  className="text-sm font-semibold max-sm:col-span-full max-sm:px-2 max-sm:pt-2.5 max-sm:text-muted sm:py-3 sm:pr-3 sm:pl-6"
                >
                  {row.label}
                </th>
                {results.map((r) => (
                  <td key={r.listing.id} role="cell" className={`${CELL} wrap-anywhere`}>
                    {row.render(r)}
                    {isBest(row, r, results) && (
                      <span className="block text-sm font-semibold text-forest">{row.best!.word}</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </dialog>
  );
}

const ROW = "align-top max-sm:grid max-sm:px-2";
const CELL = "px-2 py-3 max-sm:pt-1 max-sm:pb-3 sm:px-3";

function isBest(row: Row, result: SearchResult, all: SearchResult[]): boolean {
  if (!row.best) return false;
  const values = all.map(row.best.value);
  if (values.some((v) => v === null) || new Set(values).size === 1) return false;
  return row.best.value(result) === Math.min(...(values as number[]));
}

function Small({ children }: { children: ReactNode }) {
  return <span className="note block leading-snug">{children}</span>;
}
