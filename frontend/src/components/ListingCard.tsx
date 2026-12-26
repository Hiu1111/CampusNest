import { useId, type Ref } from "react";
import {
  HIGHLIGHT_LABEL,
  PERIOD_LABEL,
  checkedDate,
  commuteNote,
  costLabel,
  housingLabel,
  money,
  splitNote,
  tripLabel,
  utilitiesNote,
} from "../lib/format";
import type { SearchPreferences, SearchResult } from "../types/api";
import { ListingImage } from "./ListingImage";
import { ScoreBadge } from "./ScoreBadge";
import { LimitLine, SaveIcon, SourceLabel } from "./ui";

interface Props {
  result: SearchResult;
  filters: SearchPreferences;
  selected: boolean;
  onShowOnMap: () => void;
  onDetails: () => void;
  compared: boolean;
  compareFull: boolean;
  onCompare: (checked: boolean) => void;
  saved: boolean;
  onSave: () => void;
  ref?: Ref<HTMLElement>;
}

/** Enough to decide whether to look closer. Everything else is in its details. */
export function ListingCard(props: Props) {
  const { result, selected, filters } = props;
  const { listing, commute, budget } = result;
  const titleId = useId();
  const withUtilities = budget.basis === "with_utilities";
  const missing = [
    listing.mandatory_monthly_fees_cents === null && "required fees",
    withUtilities && listing.utilities_cents === null && "utilities",
  ]
    .filter(Boolean)
    .join(" and ");
  const live = listing.source_kind === "rentcast";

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
              {budget.split_between > 1 && <p className="mt-1.5 text-sm font-semibold">{splitNote(budget)}</p>}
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
          <p className="text-[0.9375rem] font-semibold">{costLabel(listing, budget)}</p>
          <LimitLine
            used={budget.known_recurring_cost_cents}
            of={filters.max_monthly_budget_cents}
            limit={money(filters.max_monthly_budget_cents)}
          />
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
                {budget.split_between > 1 && " for the home"}
              </p>
            )}
            {!withUtilities && (
              <p>
                {utilitiesNote(listing.utilities_cents)}
                {listing.utilities_cents ? (budget.split_between > 1 ? " extra for the home" : " extra") : ""}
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
          <LimitLine
            used={commute.estimated_minutes}
            of={filters.max_commute_minutes}
            limit={`${filters.max_commute_minutes} min`}
          />
          <p className="note leading-snug">{commuteNote(commute)}</p>
        </div>
      </div>

      {result.ai_note && (
        <p className="mt-3 max-w-[42rem] text-sm">
          <strong>AI note:</strong> {result.ai_note}
        </p>
      )}
      {listing.rent_scope === "unknown" && (
        <p className="caution mt-3">
          <strong>Check this rent before counting on it.</strong> It may be for one room or a mistake. Ask what it
          covers.
        </p>
      )}
      {result.warnings.includes("stale_source") && (
        <p className="caution mt-3">
          <strong>This may be out of date.</strong> It was last {live ? "seen active" : "checked"} on{" "}
          {checkedDate(listing)}.
        </p>
      )}

      <div className="mt-3 -mb-1 flex flex-wrap items-center gap-x-5 gap-y-1 text-[0.9375rem]">
        <button type="button" className="btn-secondary" onClick={props.onDetails}>
          Details <span className="sr-only">for {listing.title}</span>
        </button>
        <button type="button" aria-pressed={props.saved} className={ACTION} onClick={props.onSave}>
          <SaveIcon saved={props.saved} />
          {/* The spoken name stays the same: the pressed state says whether it is saved. */}
          <span aria-hidden="true">{props.saved ? "Saved" : "Save"}</span>
          <span className="sr-only">Save {listing.title}</span>
        </button>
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
        {listing.latitude !== null && (
          <button type="button" aria-pressed={selected} className={ACTION} onClick={props.onShowOnMap}>
            <span aria-hidden="true" className="sm:hidden">
              Map
            </span>
            <span aria-hidden="true" className="max-sm:hidden">
              Show on map
            </span>
            <span className="sr-only">Show on map {listing.title}</span>
          </button>
        )}
        {listing.source_url && (
          <a href={listing.source_url} target="_blank" rel="noopener noreferrer nofollow" className="link wrap-anywhere">
            View original on {new URL(listing.source_url).hostname}
            <span className="sr-only"> for {listing.title} (opens in a new tab)</span>
          </a>
        )}
      </div>
    </article>
  );
}

const ACTION = "inline-flex min-h-11 items-center rounded-control font-semibold hover:underline underline-offset-4";
