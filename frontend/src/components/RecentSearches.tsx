import { Link } from "react-router";
import { calendarDate, money, MODE_LABEL } from "../lib/format";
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
    <section aria-labelledby="recent" className="mt-8">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h2 id="recent" className="text-xl font-bold">
          Recent searches
        </h2>
        <button
          type="button"
          className="min-h-11 rounded font-semibold text-forest underline"
          onClick={() => recentSearches.set([])}
        >
          Clear all
        </button>
      </div>
      <ul className="divide-y divide-line rounded-2xl border border-line bg-card">
        {searches.map((s) => {
          const settings = describeSettings(s.search);
          return (
            <li key={s.search} className="flex items-center gap-2 pr-2">
              <Link to={`/results?${s.search}`} className="min-w-0 flex-1 rounded-2xl px-4 py-3 hover:bg-mist">
                <span className="block font-semibold">{s.campus}</span>
                <span className="block text-sm text-muted">{settings}</span>
              </Link>
              <button
                type="button"
                aria-label={`Remove search: ${s.campus}, ${settings}`}
                className="flex size-11 shrink-0 items-center justify-center rounded-lg text-xl text-muted hover:bg-mist"
                onClick={() => forgetSearch(s.search)}
              >
                <span aria-hidden="true">×</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-1.5 text-sm text-muted">Kept in this browser only.</p>
    </section>
  );
}
