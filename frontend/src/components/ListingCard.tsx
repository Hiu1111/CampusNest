import { useId, type ReactNode, type Ref } from "react";
import {
  BASIS_COST,
  HIGHLIGHT_LABEL,
  RENT_COVERS,
  checkedDate,
  housingLabel,
  PERIOD_LABEL,
  calendarDate,
  commuteNote,
  money,
  phone,
  tripLabel,
  unverifiedCosts,
  utilitiesNote,
} from "../lib/format";
import type { Listing, SearchResult } from "../types/api";
import { ListingImage } from "./ListingImage";
import { ScoreBadge, ScoreDetails } from "./ScoreBadge";

const NOT_STATED = <span className="italic text-muted">Not stated</span>;

interface Props {
  result: SearchResult;
  selected: boolean;
  onShowOnMap: () => void;
  compared: boolean;
  compareFull: boolean;
  onCompare: (checked: boolean) => void;
  saved: boolean;
  onSave: () => void;
  ref?: Ref<HTMLElement>;
}

export function ListingCard(props: Props) {
  const { result, selected } = props;
  const { listing, commute, budget } = result;
  const titleId = useId();
  const feesUnknown = listing.mandatory_monthly_fees_cents === null;
  const utilities = listing.utilities_cents;
  const withUtilities = budget.basis === "with_utilities";
  const demo = listing.source_kind === "demo";
  const live = listing.source_kind === "rentcast";
  const checked = checkedDate(listing);
  const unverified = unverifiedCosts(budget);
  const missing = [feesUnknown && "required fees", withUtilities && utilities === null && "utilities"]
    .filter(Boolean)
    .join(" and ");

  return (
    <article
      ref={props.ref}
      aria-labelledby={titleId}
      className={`scroll-mt-4 rounded-2xl border bg-card p-4 sm:p-5 ${selected ? "border-forest ring-2 ring-forest" : "border-line"}`}
    >
      <div className="flex gap-4">
        <ListingImage listing={listing} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap gap-1.5 text-xs font-semibold">
            <span className={`rounded px-2 py-0.5 ${demo ? "bg-demo text-demo-ink" : "bg-mist text-forest"}`}>
              {demo ? "Demo — fictional data" : live ? "Real listing from RentCast" : `Imported from ${listing.source_name}`}
            </span>
            {result.highlights.map((h) => (
              <span key={h} className="rounded bg-forest px-2 py-0.5 text-white">
                {HIGHLIGHT_LABEL[h]}
              </span>
            ))}
          </p>
          <h3 id={titleId} className="mt-1 text-xl font-bold leading-snug">
            {listing.title}
          </h3>
          <p className="text-sm text-muted">
            {housingLabel(listing)} · {listing.address_or_area}
          </p>
        </div>
        <ScoreBadge result={result} />
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <p className="font-display text-2xl font-bold tabular-nums">
            {money(budget.known_recurring_cost_cents)}
            <span className="font-sans text-base font-normal text-muted"> / month</span>
          </p>
          <p className="text-sm text-muted">
            {listing.rent_period !== "month" &&
              `Averaged from ${money(listing.rent_cents)} per ${PERIOD_LABEL[listing.rent_period]}. `}
            {BASIS_COST[budget.basis]}
            {`, for ${RENT_COVERS[listing.rent_scope]}`}
          </p>
          {missing && <p className="text-sm font-semibold">Excludes unknown {missing}</p>}
          {budget.basis === "rent_only" && !!listing.mandatory_monthly_fees_cents && (
            <p className="text-sm font-semibold">
              Plus {money(listing.mandatory_monthly_fees_cents)} / month in required fees
            </p>
          )}
          {!withUtilities && <p className="text-sm text-muted">{utilitiesNote(utilities)}{utilities ? " extra" : ""}</p>}
        </div>
        <div>
          {commute.estimated_minutes === null ? (
            <p className="font-display text-2xl font-bold">Commute unknown</p>
          ) : (
            <p className="font-display text-2xl font-bold tabular-nums">
              {commute.estimated_minutes}
              <span className="font-sans text-base font-normal text-muted">
                {" "}
                min {tripLabel(commute)}
              </span>
            </p>
          )}
          <p className="text-sm text-muted">{commuteNote(commute)}</p>
        </div>
      </div>

      <p className="mt-4 rounded-lg bg-mist px-3 py-2">{result.explanation}</p>
      {result.ai_note && (
        <p className="mt-2 text-sm">
          <strong>AI note:</strong> {result.ai_note}
        </p>
      )}

      {result.match_status === "provisional" && (
        <p className="mt-2 text-sm">
          <strong>Provisional score.</strong> It uses the known cost and the estimated commute only.{" "}
          {unverified && `${unverified} are unverified and could raise the cost.`}
        </p>
      )}

      {listing.rent_scope === "unknown" && (
        <p className="mt-4 rounded-lg bg-demo px-3 py-2 text-demo-ink">
          <strong>Check this rent before counting on it.</strong> The rent or size is far below similar
          homes nearby, so it may be for one room or a mistake. Ask what it covers.
        </p>
      )}

      {!demo && (
        <div className="mt-4">
          {result.warnings.includes("stale_source") && (
            <p className="mb-2 rounded-lg bg-demo px-3 py-2 text-demo-ink">
              <strong>This may be out of date.</strong> It was last {live ? "seen active" : "checked"} on{" "}
              {checked}.
            </p>
          )}
          <p className="text-sm">
            {live
              ? `RentCast last saw this listing active on ${checked}.${listing.listed_on ? ` First listed ${calendarDate(listing.listed_on)}.` : ""}`
              : listing.listing_status === "listed"
              ? `Listed as available when checked on ${checked}.`
              : `Checked on ${checked}. The source didn’t say if it’s still available.`}
          </p>
          {listing.source_url && (
            <a
              href={listing.source_url}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex min-h-11 items-center rounded font-semibold text-forest underline wrap-anywhere"
            >
              View original on {new URL(listing.source_url).hostname}
              <span className="sr-only"> for {listing.title} (opens in a new tab)</span>
            </a>
          )}
          {!listing.source_url && <Contact listing={listing} />}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1">
        {listing.latitude !== null && (
          <button
            type="button"
            aria-pressed={selected}
            className="min-h-11 rounded font-semibold text-forest underline"
            onClick={props.onShowOnMap}
          >
            Show on map <span className="sr-only">{listing.title}</span>
          </button>
        )}
        <label className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold has-disabled:cursor-not-allowed has-disabled:text-muted">
          <input
            type="checkbox"
            className="size-5 accent-forest"
            checked={props.compared}
            disabled={props.compareFull && !props.compared}
            onChange={(e) => props.onCompare(e.target.checked)}
          />
          Compare <span className="sr-only">{listing.title}</span>
        </label>
        <button
          type="button"
          aria-pressed={props.saved}
          className="inline-flex min-h-11 items-center gap-2 rounded font-semibold text-forest"
          onClick={props.onSave}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className={`size-5 stroke-forest ${props.saved ? "fill-forest" : "fill-none"}`}
            strokeWidth="2"
            strokeLinejoin="round"
          >
            <path d="M12 20.5 4.2 12.9a5 5 0 0 1 7-7.1l.8.8.8-.8a5 5 0 0 1 7 7.1z" />
          </svg>
          {/* The spoken name stays the same: the pressed state says whether it is saved. */}
          <span aria-hidden="true" className="underline">
            {props.saved ? "Saved" : "Save"}
          </span>
          <span className="sr-only">Save {listing.title}</span>
        </button>
      </div>

      <details>
        <summary className="flex min-h-11 w-fit items-center rounded font-semibold text-forest underline">
          Costs and details
          <span className="sr-only"> for {listing.title}</span>
        </summary>
        <div className="grid gap-x-8 sm:grid-cols-2">
          <dl>
            <Row label="Rent">
              {money(listing.rent_cents)} / {PERIOD_LABEL[listing.rent_period]}
            </Row>
            <Row label="Required fees">
              {feesUnknown ? NOT_STATED : `${money(listing.mandatory_monthly_fees_cents!)} / month`}
            </Row>
            <Row label="Utilities">
              {utilities === null
                ? NOT_STATED
                : utilities === 0
                  ? "Included in rent"
                  : `${money(utilities)} / month extra`}
            </Row>
            <Row label="Known monthly total">
              <strong>{money(budget.total_known_monthly_cents)} / month</strong>
              {budget.status === "partial" && " plus unknowns"}
            </Row>
            <Row label="One-time costs">
              {budget.one_time_costs_cents === null ? NOT_STATED : money(budget.one_time_costs_cents)}
            </Row>
          </dl>
          <dl>
            <Row label="Bedrooms covered by rent">
              {listing.bedrooms === null
                ? NOT_STATED
                : listing.bedrooms === 0
                  ? "Studio"
                  : listing.bedrooms}
            </Row>
            <Row label="Bathrooms">{listing.bathrooms ?? NOT_STATED}</Row>
            <Row label="Available from">
              {listing.available_from ? calendarDate(listing.available_from) : NOT_STATED}
            </Row>
            <Row label="Source">
              {demo ? `Demo data, written ${checked}` : `${listing.source_name}, ${live ? "last seen" : "checked"} ${checked}`}
            </Row>
          </dl>
        </div>
        <ScoreDetails result={result} />
        <p className="mt-3 text-sm text-muted">
          {demo
            ? "There’s no original listing to open because this home is fictional."
            : "Costs are what the source stated. We haven’t verified them."}
        </p>
      </details>
    </article>
  );
}

/** What we can offer when the source gives no link to the listing itself. */
function Contact({ listing: l }: { listing: Listing }) {
  const reachable = l.listed_by || l.contact_phone || l.contact_url || l.mls_number;
  return (
    <div className="mt-1 text-sm">
      <p>
        {l.source_name} doesn’t give a link to the original listing.
        {!reachable && " It didn’t name who listed it either."}
      </p>
      {reachable && (
        <p className="flex flex-wrap items-center gap-x-4">
          {l.listed_by && <span>Listed by {l.listed_by}</span>}
          {l.contact_phone && (
            <a className={CONTACT_LINK} href={`tel:+1${l.contact_phone}`}>
              {phone(l.contact_phone)}
            </a>
          )}
          {l.contact_url && (
            <a
              className={CONTACT_LINK}
              href={l.contact_url}
              target="_blank"
              rel="noopener noreferrer nofollow"
            >
              Lister’s website<span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
          {l.mls_number && <span className="wrap-anywhere">Listing number: {l.mls_number}</span>}
        </p>
      )}
    </div>
  );
}

const CONTACT_LINK = "inline-flex min-h-11 items-center rounded font-semibold text-forest underline";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-line py-2 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}
