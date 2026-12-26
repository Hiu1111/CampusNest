import { unverifiedCosts } from "../lib/format";
import type { SearchResult } from "../types/api";

export function ScoreBadge({ result }: { result: SearchResult }) {
  if (result.score === null) return null;
  return (
    <p className="shrink-0 text-right leading-tight">
      <span className="font-display text-2xl font-bold tabular-nums text-forest">
        {Math.round(result.score)}
      </span>
      <span className="text-sm text-muted">
        <span aria-hidden="true">/100</span>
        <span className="sr-only"> out of 100</span>
        <span className="block">{result.match_status === "provisional" ? "provisional" : "match"}</span>
      </span>
    </p>
  );
}

/** The arithmetic behind the score, so nobody has to take it on trust. */
export function ScoreDetails({ result }: { result: SearchResult }) {
  const b = result.score_breakdown;
  if (result.score === null || !b) return null;
  const parts = [
    { label: "Cost", value: b.affordability, weight: b.affordability_weight, what: "of your budget left over" },
    { label: "Commute", value: b.commute, weight: b.commute_weight, what: "of your time limit left over" },
  ];
  return (
    <section className="mt-4">
      <h4 className="font-semibold">
        How the {result.match_status === "provisional" ? "provisional" : "match"} score adds up
      </h4>
      <ul className="mt-2 grid gap-2">
        {parts.map((p) => (
          <li key={p.label} className="text-sm">
            <div className="flex justify-between gap-3">
              <span>
                {p.label}: {Math.round(p.value * 100)}% {p.what}, weighted {p.weight * 100}%
              </span>
              <span className="font-semibold tabular-nums">
                {(p.value * p.weight * 100).toFixed(1)}
              </span>
            </div>
            <div aria-hidden="true" className="mt-1 h-1.5 rounded-full bg-line">
              <div className="h-full rounded-full bg-forest" style={{ width: `${p.value * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-muted">
        Total {result.score.toFixed(1)}. A home right at both your limits scores 0, so any score
        above 0 beats what you asked for.
      </p>
      {result.match_status === "provisional" && result.budget.unknown_recurring_items.length > 0 && (
        <p className="mt-2 text-sm font-semibold">
          {unverifiedCosts(result.budget)} aren’t in this score. Any extra cost would lower it.
        </p>
      )}
    </section>
  );
}
