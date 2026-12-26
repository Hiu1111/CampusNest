import { useEffect, useRef, type ReactNode } from "react";
import { PERIOD_LABEL, calendarDate, checkedDate, commuteNote, housingLabel, money, tripLabel } from "../lib/format";
import type { SearchResult } from "../types/api";

interface Props {
  results: SearchResult[];
  onClose: () => void;
  onRemove: (id: string) => void;
}

const UNKNOWN = <span className="italic text-muted">Not stated</span>;
const monthly = (cents: number | null) => (cents === null ? UNKNOWN : `${money(cents)} / month`);

const ROWS: { label: string; render: (r: SearchResult) => ReactNode }[] = [
  {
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
  {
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
  { label: "Required fees", render: (r) => monthly(r.listing.mandatory_monthly_fees_cents) },
  {
    label: "Utilities",
    render: ({ listing: l }) => (l.utilities_cents === 0 ? "Included" : monthly(l.utilities_cents)),
  },
  {
    label: "Known monthly total",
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
  {
    label: "One-time costs",
    render: ({ budget: b }) =>
      b.one_time_costs_cents === null ? UNKNOWN : money(b.one_time_costs_cents),
  },
  {
    label: "Commute",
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
  { label: "Housing type", render: (r) => housingLabel(r.listing) },
  {
    label: "Rent covers",
    render: ({ listing: l }) =>
      ({ per_person: "One person’s share", whole_unit: "The entire home", unknown: "The entire home or one room" })[l.rent_scope],
  },
  {
    label: "Bedrooms",
    render: ({ listing: l }) =>
      l.bedrooms === null ? UNKNOWN : l.bedrooms === 0 ? "Studio" : l.bedrooms,
  },
  {
    label: "Available from",
    render: ({ listing: l }) => (l.available_from ? calendarDate(l.available_from) : UNKNOWN),
  },
  {
    label: "Source",
    render: ({ listing: l, warnings }) => (
      <>
        {l.source_kind === "demo" ? "Demo — fictional data" : l.source_name}
        {l.source_kind !== "demo" && <Small>
            {l.source_kind === "rentcast" ? "Last seen active" : "Checked"} {checkedDate(l)}
          </Small>}
        {warnings.includes("stale_source") && (
          <span className="mt-1 block rounded bg-demo px-2 py-0.5 text-demo-ink">
            May be out of date
          </span>
        )}
        {l.source_kind !== "demo" && !l.source_url && <Small>No link to the original listing</Small>}
        {l.source_url && (
          <a
            href={l.source_url}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="mt-1 inline-block font-semibold text-forest underline"
          >
            View original<span className="sr-only"> for {l.title} (opens in a new tab)</span>
          </a>
        )}
      </>
    ),
  },
];

export function CompareDialog({ results, onClose, onRemove }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal(); // traps focus, and Escape closes it
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="compare-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto max-h-[92dvh] w-[min(64rem,96vw)] rounded-2xl bg-card p-0 text-ink shadow-xl backdrop:bg-ink/50"
    >
      <div className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-line bg-card px-5 py-3">
        <h2 id="compare-title" className="text-2xl font-bold">
          Compare homes
        </h2>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Comparison table">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="align-top">
              <th scope="col" className="sticky left-0 z-10 w-28 bg-card p-3 sm:w-44">
                <span className="sr-only">Detail</span>
              </th>
              {results.map(({ listing }) => (
                <th key={listing.id} scope="col" className="min-w-44 p-3">
                  <span className="block font-display text-lg leading-snug">{listing.title}</span>
                  <span className="block text-sm font-normal text-muted">
                    {listing.address_or_area}
                  </span>
                  <button
                    type="button"
                    className="min-h-11 text-sm font-semibold text-forest underline"
                    onClick={() => onRemove(listing.id)}
                  >
                    Remove <span className="sr-only">{listing.title}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => (
              <tr key={row.label} className="border-t border-line align-top">
                <th scope="row" className="sticky left-0 z-10 bg-card p-3 text-sm font-semibold">
                  {row.label}
                </th>
                {results.map((r) => (
                  <td key={r.listing.id} className="p-3">
                    {row.render(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </dialog>
  );
}

function Small({ children }: { children: ReactNode }) {
  return <span className="block text-sm text-muted">{children}</span>;
}
