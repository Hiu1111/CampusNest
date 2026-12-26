import type { ReactNode } from "react";
import {
  PERIOD_LABEL,
  calendarDate,
  campusLabel,
  checkedDate,
  commuteNote,
  costLabel,
  housingLabel,
  miles,
  money,
  phone,
  tripLabel,
  unverifiedCosts,
} from "../lib/format";
import type { Campus, Listing, SearchPreferences, SearchResult } from "../types/api";
import { AddressSearch } from "./AddressSearch";
import { Dialog } from "./Dialog";
import { SpotMap } from "./ListingImage";
import { ScoreDetails } from "./ScoreBadge";
import { SaveIcon, SourceLabel } from "./ui";

interface Props {
  result: SearchResult;
  campus: Campus;
  filters: SearchPreferences;
  saved: boolean;
  onSave: () => void;
  compared: boolean;
  compareFull: boolean;
  onCompare: (checked: boolean) => void;
  onShowOnMap: () => void;
  onClose: () => void;
}

const NOT_STATED = <span className="italic text-muted">Not stated</span>;

export function DetailsDialog(props: Props) {
  const { result, campus, filters } = props;
  const { listing, budget, commute } = result;
  const demo = listing.source_kind === "demo";
  const people = budget.split_between;
  const unverified = unverifiedCosts(budget);
  return (
    <Dialog
      title={listing.title}
      onClose={props.onClose}
      width="sm:w-[min(48rem,94vw)]"
      footer={
        <>
          <button type="button" aria-pressed={props.saved} className="btn-primary" onClick={props.onSave}>
            <SaveIcon saved={props.saved} />
            <span aria-hidden="true">{props.saved ? "Saved" : "Save"}</span>
            <span className="sr-only">Save this home</span>
          </button>
          <button
            type="button"
            aria-pressed={props.compared}
            className="btn-secondary"
            disabled={props.compareFull && !props.compared}
            onClick={() => props.onCompare(!props.compared)}
          >
            {props.compared ? "Remove from comparison" : "Add to comparison"}
          </button>
          {listing.latitude !== null && (
            <button type="button" className="link" onClick={props.onShowOnMap}>
              Show on map
            </button>
          )}
        </>
      }
    >
      <div className="px-4 pt-5 pb-8 sm:px-6">
        <div className="flex gap-4 sm:gap-6">
          <div className="min-w-0 flex-1">
            <p className="figure text-[2rem] leading-none">
              {money(budget.known_recurring_cost_cents)}
              <span className="text-base font-normal tracking-normal text-muted"> / month</span>
            </p>
            <p className="mt-2 font-semibold">{costLabel(listing, budget)}</p>
            <p className="note mt-1">
              {housingLabel(listing)} · {listing.address_or_area}
            </p>
            <p className="mt-2">
              <SourceLabel kind={listing.source_kind} name={listing.source_name} />
            </p>
          </div>
          <div aria-hidden="true" className="aspect-square w-24 shrink-0 self-start overflow-hidden rounded-control sm:aspect-[4/3] sm:w-44">
            <SpotMap place={listing} />
          </div>
        </div>
        <p className="mt-4">{result.explanation}</p>
        {result.ai_note && (
          <p className="mt-1.5 text-sm">
            <strong>AI note:</strong> {result.ai_note}
          </p>
        )}
        {result.match_status === "provisional" && (
          <p className="mt-1.5 text-sm">
            <strong>Provisional score.</strong> It uses the known cost and the estimated commute only.{" "}
            {unverified && `${unverified} are unverified and could raise the cost.`}
          </p>
        )}

        <Section title="Costs">
          <CostTable result={result} people={people} />
          {people > 1 && (
            <p className="note mt-2">
              An even split between {people} people. The group usually signs for the full rent together, so ask what
              happens if someone leaves.
            </p>
          )}
          {budget.split_unclear && (
            <p className="note mt-2">
              We didn’t split this, because the source doesn’t say if the rent is for one room or the entire home.
            </p>
          )}
          <p className="note mt-2">
            {demo ? "These costs are made up." : "Costs are what the source stated. We haven’t verified them."}
          </p>
        </Section>

        <Section title="Trip to campus">
          <dl>
            <Row label="Time each way">
              {commute.estimated_minutes === null ? (
                <span className="italic text-muted">Unknown</span>
              ) : (
                `${commute.estimated_minutes} min ${tripLabel(commute)}`
              )}
            </Row>
            <Row label="Your limit">{filters.max_commute_minutes} min</Row>
            {commute.distance_meters !== null && <Row label="Distance">{miles(commute.distance_meters)}</Row>}
            <Row label="To">
              {campusLabel(campus)}
              {campus.address && `, ${campus.address}`}
            </Row>
          </dl>
          <p className="note mt-2">{commuteNote(commute)}</p>
        </Section>

        <Section title="The home">
          <dl>
            <Row label="Type">{housingLabel(listing)}</Row>
            <Row label="Bedrooms covered by rent">
              {listing.bedrooms === null ? NOT_STATED : listing.bedrooms === 0 ? "Studio" : listing.bedrooms}
            </Row>
            <Row label="Bathrooms">{listing.bathrooms ?? NOT_STATED}</Row>
            <Row label="Available from">
              {listing.available_from ? calendarDate(listing.available_from) : NOT_STATED}
            </Row>
          </dl>
        </Section>

        <Section title="Where this came from">
          <Source listing={listing} />
        </Section>

        <ScoreDetails result={result} />
      </div>
    </Dialog>
  );
}

function CostTable({ result, people }: { result: SearchResult; people: number }) {
  const { listing: l, budget: b } = result;
  const split = people > 1;
  const share = (cents: number) => Math.ceil(cents / people);
  const rows: { label: string; cents: number | null; none?: string }[] = [
    { label: "Rent", cents: l.monthly_rent_cents },
    { label: "Required fees", cents: l.mandatory_monthly_fees_cents, none: "None" },
    { label: "Utilities", cents: l.utilities_cents, none: "Included in rent" },
  ];
  const whole = rows.reduce((sum, r) => sum + (r.cents ?? 0), 0);
  const show = (cents: number | null, none = "$0") =>
    cents === null ? NOT_STATED : cents === 0 ? none : money(cents);
  return (
    <table className="w-full text-[0.9375rem]">
      <thead>
        <tr className="border-b border-line text-sm">
          <th scope="col" className="py-2 text-left font-normal text-muted">
            Each month
          </th>
          <th scope="col" className={NUMBER}>
            {l.rent_scope === "per_person" ? "This room" : l.rent_scope === "unknown" ? "As listed" : "Whole home"}
          </th>
          {split && (
            <th scope="col" className={NUMBER}>
              Your share
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} className="border-b border-line">
            <th scope="row" className="py-2.5 text-left font-normal">
              {r.label}
            </th>
            <td className={NUMBER}>{show(r.cents, r.none)}</td>
            {split && <td className={NUMBER}>{r.cents ? money(share(r.cents)) : show(r.cents, r.none)}</td>}
          </tr>
        ))}
        <tr className="border-b border-line font-semibold">
          <th scope="row" className="py-2.5 text-left">
            Known total{b.status === "partial" && <span className="font-normal"> plus unknowns</span>}
          </th>
          <td className={`${NUMBER} font-bold`}>{money(whole)}</td>
          {split && <td className={`${NUMBER} font-bold`}>{money(b.total_known_monthly_cents)}</td>}
        </tr>
        <tr>
          <th scope="row" className="py-2.5 text-left font-normal">
            One-time costs
          </th>
          <td className={NUMBER}>{show(b.one_time_costs_cents, "None")}</td>
          {split && <td className={NUMBER}>{b.one_time_costs_cents ? money(share(b.one_time_costs_cents)) : show(b.one_time_costs_cents, "None")}</td>}
        </tr>
        {l.rent_period !== "month" && (
          <tr>
            <td colSpan={3} className="note pb-2">
              Rent averaged from {money(l.rent_cents)} per {PERIOD_LABEL[l.rent_period]}.
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

function Source({ listing: l }: { listing: Listing }) {
  const checked = checkedDate(l);
  if (l.source_kind === "demo")
    return (
      <p>
        Demo data, written {checked}. There’s no original listing to open because this home is fictional.
      </p>
    );
  const reachable = l.listed_by || l.contact_phone || l.contact_url || l.mls_number;
  return (
    <>
      <p>
        {l.source_kind === "rentcast"
          ? `RentCast last saw this listing active on ${checked}.${l.listed_on ? ` First listed ${calendarDate(l.listed_on)}.` : ""}`
          : l.listing_status === "listed"
            ? `${l.source_name} showed it as available when checked on ${checked}.`
            : `From ${l.source_name}, checked on ${checked}. The source didn’t say if it’s still available.`}
      </p>
      {l.source_url ? (
        <a href={l.source_url} target="_blank" rel="noopener noreferrer nofollow" className="link wrap-anywhere">
          View original on {new URL(l.source_url).hostname}
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      ) : (
        <>
          <p className="mt-2">
            {l.source_name} doesn’t give a link to the original listing.
            {!reachable && " It didn’t name who listed it either."}
          </p>
          {reachable && (
            <p className="flex flex-wrap items-center gap-x-4">
              {l.listed_by && <span>Listed by {l.listed_by}</span>}
              {l.contact_phone && (
                <a className="link" href={`tel:+1${l.contact_phone}`}>
                  {phone(l.contact_phone)}
                </a>
              )}
              {l.contact_url && (
                <a className="link" href={l.contact_url} target="_blank" rel="noopener noreferrer nofollow">
                  Lister’s website<span className="sr-only"> (opens in a new tab)</span>
                </a>
              )}
              {l.mls_number && <span className="wrap-anywhere">Listing number: {l.mls_number}</span>}
            </p>
          )}
          <AddressSearch listing={l} explain />
        </>
      )}
    </>
  );
}

const NUMBER = "py-2.5 pl-4 text-right";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-7">
      <h3 className="mb-1 font-bold">{title}</h3>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-6 border-b border-line py-2.5 text-[0.9375rem]">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}
