import { useId, useState, type ReactNode, type Ref } from "react";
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
import type { Listing, SearchPreferences, SearchResult } from "../types/api";
import { ListingImage } from "./ListingImage";
import { ScoreBadge, ScoreDetails } from "./ScoreBadge";
import { Chevron, LimitLine, SourceLabel } from "./ui";

const NOT_STATED = <span className="italic text-muted">Not stated</span>;

interface Props {
  result: SearchResult;
  filters: SearchPreferences;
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
  const { result, selected, filters } = props;
  const { listing, commute, budget } = result;
  const titleId = useId();
  const [open, setOpen] = useState(false);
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
      className={`scroll-mt-(--filters) scroll-mb-24 border-b border-line px-4 py-5 transition-colors sm:px-6 ${selected ? "bg-mist" : ""}`}
    >
      <div className="flex gap-4 sm:gap-5">
        <ListingImage listing={listing} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="figure text-[1.625rem] leading-none">
                {money(budget.known_recurring_cost_cents)}
                <span className="text-base font-normal tracking-normal text-muted"> / month</span>
              </p>
              {result.highlights.length > 0 && (
                <p className="mt-1.5 text-sm font-semibold text-forest">
                  {result.highlights.map((h) => HIGHLIGHT_LABEL[h]).join(", ")}
                </p>
              )}
            </div>
            <ScoreBadge result={result} />
          </div>
          <h3 id={titleId} className="mt-2.5 text-[1.0625rem] leading-snug font-semibold">
            {listing.title}
          </h3>
          <p className="note">
            {housingLabel(listing)} · {listing.address_or_area}
          </p>
          <p className="mt-1.5">
            <SourceLabel kind={listing.source_kind} name={listing.source_name} />
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2">
        <div>
          <p className="text-[0.9375rem] font-semibold">
            {BASIS_COST[budget.basis]}, for {RENT_COVERS[listing.rent_scope]}
          </p>
          <LimitLine used={budget.known_recurring_cost_cents} of={filters.max_monthly_budget_cents} limit={money(filters.max_monthly_budget_cents)} />
          <div className="note leading-snug">
            {listing.rent_period !== "month" && (
              <p>
                Averaged from {money(listing.rent_cents)} per {PERIOD_LABEL[listing.rent_period]}.
              </p>
            )}
            {missing && <p className="font-semibold text-ink">Excludes unknown {missing}</p>}
            {budget.basis === "rent_only" && !!listing.mandatory_monthly_fees_cents && (
              <p className="font-semibold text-ink">
                Plus {money(listing.mandatory_monthly_fees_cents)} / month in required fees
              </p>
            )}
            {!withUtilities && (
              <p>
                {utilitiesNote(utilities)}
                {utilities ? " extra" : ""}
              </p>
            )}
          </div>
        </div>
        <div>
          <p className="text-[0.9375rem] font-semibold">
            {commute.estimated_minutes === null
              ? "Commute unknown"
              : `${commute.estimated_minutes} min ${tripLabel(commute)}`}
          </p>
          <LimitLine used={commute.estimated_minutes} of={filters.max_commute_minutes} limit={`${filters.max_commute_minutes} min`} />
          <p className="note leading-snug">{commuteNote(commute)}</p>
        </div>
      </div>

      <p className="mt-3 max-w-[42rem]">{result.explanation}</p>
      {result.ai_note && (
        <p className="mt-1.5 max-w-[42rem] text-sm">
          <strong>AI note:</strong> {result.ai_note}
        </p>
      )}

      {result.match_status === "provisional" && (
        <p className="mt-1.5 max-w-[42rem] text-sm">
          <strong>Provisional score.</strong> It uses the known cost and the estimated commute only.{" "}
          {unverified && `${unverified} are unverified and could raise the cost.`}
        </p>
      )}

      {listing.rent_scope === "unknown" && (
        <p className="caution mt-3">
          <strong>Check this rent before counting on it.</strong> The rent or size is far below similar
          homes nearby, so it may be for one room or a mistake. Ask what it covers.
        </p>
      )}

      {!demo && (
        <div className="mt-3">
          {result.warnings.includes("stale_source") && (
            <p className="caution mb-2">
              <strong>This may be out of date.</strong> It was last {live ? "seen active" : "checked"} on{" "}
              {checked}.
            </p>
          )}
          <p className="note">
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
              className="link wrap-anywhere"
            >
              View original on {new URL(listing.source_url).hostname}
              <span className="sr-only"> for {listing.title} (opens in a new tab)</span>
            </a>
          )}
          {!listing.source_url && <Contact listing={listing} />}
        </div>
      )}

      <div className="mt-2 -mb-2 flex flex-wrap items-center gap-x-5 text-[0.9375rem]">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${titleId}-details`}
          className={ACTION}
          onClick={() => setOpen(!open)}
        >
          Costs and details
          <span className="sr-only"> for {listing.title}</span>
          <Chevron open={open} />
        </button>
        {listing.latitude !== null && (
          <button type="button" aria-pressed={selected} className={ACTION} onClick={props.onShowOnMap}>
            Show on map <span className="sr-only">{listing.title}</span>
          </button>
        )}
        <label className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold has-disabled:cursor-not-allowed has-disabled:text-muted">
          <input
            type="checkbox"
            className="size-[1.125rem] accent-forest"
            checked={props.compared}
            disabled={props.compareFull && !props.compared}
            onChange={(e) => props.onCompare(e.target.checked)}
          />
          Compare <span className="sr-only">{listing.title}</span>
        </label>
        <button type="button" aria-pressed={props.saved} className={ACTION} onClick={props.onSave}>
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className={`mr-1.5 size-4 stroke-current ${props.saved ? "fill-current" : "fill-none"}`}
            strokeWidth="1.6"
            strokeLinejoin="round"
          >
            <path d="M3.5 1.8h9v12.4L8 10.8l-4.5 3.4z" />
          </svg>
          {/* The spoken name stays the same: the pressed state says whether it is saved. */}
          <span aria-hidden="true">{props.saved ? "Saved" : "Save"}</span>
          <span className="sr-only">Save {listing.title}</span>
        </button>
      </div>

      <div id={`${titleId}-details`} hidden={!open} className="mt-3 border-t border-line pt-1 pb-1">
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
        <p className="note mt-3">
          {demo
            ? "There’s no original listing to open because this home is fictional."
            : "Costs are what the source stated. We haven’t verified them."}
        </p>
      </div>
    </article>
  );
}

/** What we can offer when the source gives no link to the listing itself. */
function Contact({ listing: l }: { listing: Listing }) {
  const reachable = l.listed_by || l.contact_phone || l.contact_url || l.mls_number;
  return (
    <div className="text-sm">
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

const CONTACT_LINK = "link";
const ACTION = "inline-flex min-h-11 items-center rounded-control font-semibold hover:underline underline-offset-4";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-line py-2.5 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}
