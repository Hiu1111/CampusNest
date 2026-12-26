import type { ReactNode } from "react";
import { PERIOD_LABEL, calendarDate, checkedDate, commuteNote, housingLabel, money, tripLabel } from "../lib/format";
import type { SearchResult } from "../types/api";
import { AddressSearch } from "./AddressSearch";
import { ComparisonTable, Small } from "./ComparisonTable";

interface Props {
  results: SearchResult[];
  onClose: () => void;
  onRemove: (id: string) => void;
}

const UNKNOWN = <span className="italic text-muted">Not stated</span>;
const monthly = (cents: number | null) => (cents === null ? UNKNOWN : `${money(cents)} / month`);

/** An amount for the whole home has to say so when "your share" is shown beside it. */
const wholeHome = (cents: number | null, { budget: b }: SearchResult) =>
  !!cents && b.split_between > 1 && <Small>For the whole home</Small>;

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
    render: (r) => (
      <>
        {monthly(r.listing.monthly_rent_cents)}
        {wholeHome(r.listing.monthly_rent_cents, r)}
        {r.listing.rent_period !== "month" && (
          <Small>
            From {money(r.listing.rent_cents)} per {PERIOD_LABEL[r.listing.rent_period]}
          </Small>
        )}
      </>
    ),
  },
  fees: {
    label: "Required fees",
    render: (r) => (
      <>
        {monthly(r.listing.mandatory_monthly_fees_cents)}
        {wholeHome(r.listing.mandatory_monthly_fees_cents, r)}
      </>
    ),
  },
  utilities: {
    label: "Utilities",
    render: (r) => (
      <>
        {r.listing.utilities_cents === 0 ? "Included" : monthly(r.listing.utilities_cents)}
        {wholeHome(r.listing.utilities_cents, r)}
      </>
    ),
  },
  total: {
    label: "Your known monthly cost",
    best: {
      word: "Lowest",
      value: ({ budget: b }) => (b.unknown_recurring_items.length > 0 ? null : b.total_known_monthly_cents),
    },
    render: ({ budget: b }) => (
      <>
        <strong>{monthly(b.total_known_monthly_cents)}</strong>
        {b.split_between > 1 && <Small>Your share, split {b.split_between} ways</Small>}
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
    render: (r) => (
      <>
        {r.budget.one_time_costs_cents === null ? UNKNOWN : money(r.budget.one_time_costs_cents)}
        {wholeHome(r.budget.one_time_costs_cents, r)}
      </>
    ),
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
      ({ per_person: "One room, for one person", whole_unit: "The entire home", unknown: "The entire home or one room" })[l.rent_scope],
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
        <AddressSearch listing={l} />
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
  return (
    <ComparisonTable
      columns={results.map(({ listing: l }) => ({ id: l.id, title: l.title, area: l.address_or_area, place: l }))}
      groups={GROUPS.map((group) => ({
        title: group.title,
        rows: group.rows.map((row) => ({
          label: row.label,
          cells: results.map((r) => (
            <>
              {row.render(r)}
              {isBest(row, r, results) && (
                <span className="block text-sm font-semibold text-forest">{row.best!.word}</span>
              )}
            </>
          )),
        })),
      }))}
      onClose={onClose}
      onRemove={onRemove}
    />
  );
}

function isBest(row: Row, result: SearchResult, all: SearchResult[]): boolean {
  if (!row.best) return false;
  const values = all.map(row.best.value);
  if (values.some((v) => v === null) || new Set(values).size === 1) return false;
  return row.best.value(result) === Math.min(...(values as number[]));
}
