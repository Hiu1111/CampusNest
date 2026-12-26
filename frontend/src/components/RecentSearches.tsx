import { Link } from "react-router";
import { calendarDate, money, MODE_LABEL, plural } from "../lib/format";
import { HOUSING_TYPES, toPreferences } from "../lib/preferences";
import { forgetSearch, recentSearches } from "../lib/saved";
import { useStore } from "../lib/storage";

/** Settings in words, such as "$1,800 a month, 30 min by public transit". */
export function describeSettings(search: string): string {
  const p = toPreferences(new URLSearchParams(search));
  if (!p) return "";
  return [
    `${money(p.max_monthly_budget_cents)} a month`,
    `${p.max_commute_minutes} min ${MODE_LABEL[p.travel_mode]}`,
    p.roommates > 0 && plural(p.roommates, "roommate", "roommates"),
    p.area && `only in ${p.area}`,
    p.housing_type !== "any" && HOUSING_TYPES.find((t) => t.value === p.housing_type)!.label.toLowerCase(),
    p.min_bedrooms && `${p.min_bedrooms}+ bedrooms`,
    p.move_in_date && `by ${calendarDate(p.move_in_date)}`,
  ]
    .filter(Boolean)
    .join(", ");
}

export function RecentSearches() {
  const searches = useStore(recentSearches);
  if (searches.length === 0) return null;
  return (
    <section aria-labelledby="recent" className="mx-auto max-w-7xl px-4 pt-12 sm:px-6">
      <div className="flex flex-wrap items-center gap-x-4">
        <h2 id="recent" className="heading">
          Recent searches
        </h2>
        <button type="button" className="link text-sm" onClick={() => recentSearches.set([])}>
          Clear all
        </button>
      </div>
      <ul className="mt-1 grid border-t border-line sm:grid-cols-2 sm:gap-x-8 lg:grid-cols-3">
        {searches.map((s) => {
          const settings = describeSettings(s.search);
          return (
            <li key={s.search} className="flex items-center gap-1 border-b border-line">
              <Link to={`/results?${s.search}`} className="group min-w-0 flex-1 rounded-control py-3">
                <span className="block font-semibold leading-snug group-hover:underline">{s.campus}</span>
                <span className="note block">{settings}</span>
              </Link>
              <button
                type="button"
                aria-label={`Remove search: ${s.campus}, ${settings}`}
                className="flex size-11 shrink-0 items-center justify-center rounded-control text-xl text-muted hover:bg-mist hover:text-ink"
                onClick={() => forgetSearch(s.search)}
              >
                <span aria-hidden="true">×</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="note mt-2">Kept in this browser only.</p>
    </section>
  );
}
