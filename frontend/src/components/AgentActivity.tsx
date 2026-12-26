import { useState } from "react";
import type { AgentName, AgentRun } from "../types/api";
import { Chevron } from "./ui";

export const AGENTS: { name: AgentName; label: string; short: string }[] = [
  { name: "campus", label: "Campus", short: "Campus" },
  { name: "housing", label: "Housing", short: "Homes" },
  { name: "transportation", label: "Transportation", short: "Trip" },
  { name: "budget", label: "Budget", short: "Costs" },
  { name: "recommendation", label: "Recommendation", short: "Ranking" },
];

type Status = AgentRun["status"] | "waiting";
const STATUS: Record<Status, { mark: string; text: string; look: string }> = {
  waiting: { mark: "", text: "Waiting", look: "border-line bg-card" },
  running: { mark: "", text: "Working", look: "animate-working border-forest bg-forest" },
  completed: { mark: "✓", text: "Done", look: "border-forest bg-forest text-white" },
  partial: { mark: "!", text: "Done with a problem", look: "border-demo-ink bg-demo text-demo-ink" },
  failed: { mark: "×", text: "Failed", look: "border-danger bg-danger text-white" },
  skipped: { mark: "–", text: "Skipped", look: "border-field bg-card text-muted" },
};

const statusOf = (runs: AgentRun[], name: AgentName): Status =>
  runs.find((r) => r.agent === name)?.status ?? "waiting";

/** What each agent reported in this search. Shows nothing the server didn't send. */
export function AgentActivity({ runs }: { runs: AgentRun[] }) {
  return (
    <ol>
      {AGENTS.map(({ name, label }, i) => {
        const run = runs.find((r) => r.agent === name);
        const status = STATUS[run?.status ?? "waiting"];
        return (
          <li key={name} className="relative flex gap-3 pb-4 last:pb-0">
            {i < AGENTS.length - 1 && (
              <span aria-hidden="true" className="absolute top-5 bottom-0 left-[0.5625rem] w-0.5 bg-line" />
            )}
            <span
              aria-hidden="true"
              className={`relative mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-[3px] border text-xs font-bold leading-none ${status.look}`}
            >
              {status.mark}
            </span>
            <div className="min-w-0">
              <p>
                <span className="font-semibold">{label} Agent</span>{" "}
                <span className="note">
                  {status.text}
                  {run?.duration_ms != null && `, ${duration(run.duration_ms)}`}
                </span>
              </p>
              {run && <p className="text-sm">{run.summary}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** While a search runs: where it is, in one line, with the full record one click away. */
export function SearchProgress({ runs }: { runs: AgentRun[] }) {
  const [open, setOpen] = useState(false);
  const current = working(runs) || runs.at(-1)?.summary || "Starting your search";
  return (
    <section aria-label="Search progress">
      <p className="min-h-6 text-muted">{current}</p>
      <ol aria-hidden="true" className="mt-5 grid max-w-2xl grid-cols-5 gap-1.5">
        {AGENTS.map(({ name, short }) => {
          const status = statusOf(runs, name);
          return (
            <li key={name} className={`text-sm ${status === "waiting" ? "text-muted" : "font-semibold"}`}>
              <span className={`mb-1.5 block h-1 border-0 ${BAR[status]}`} />
              {short}
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="search-steps"
        className="link mt-2 text-sm no-underline hover:underline"
        onClick={() => setOpen(!open)}
      >
        {open ? "Hide the steps" : "Show each step"}
        <Chevron open={open} />
      </button>
      <div id="search-steps" hidden={!open} className="mt-3 max-w-2xl">
        <AgentActivity runs={runs} />
      </div>
    </section>
  );
}

const BAR: Record<Status, string> = {
  waiting: "bg-line",
  running: "animate-working bg-forest",
  completed: "bg-forest",
  partial: "bg-lamp",
  failed: "bg-danger",
  skipped: "bg-field",
};

/** What is happening right now, as the agents reported it. */
export const working = (runs: AgentRun[]) =>
  runs.filter((r) => r.status === "running").map((r) => r.summary).join(" · ");

function duration(ms: number): string {
  if (ms < 1) return "under 1 ms";
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** Collapsed record of a finished search. */
export function SearchRecord({ runs }: { runs: AgentRun[] }) {
  if (runs.length === 0) return null;
  // Counted even when a saved note was reused and no model was called this time.
  const notes = runs.some((r) => r.counts.ai_notes);
  return (
    <details className="group mt-6 border-t border-line pt-2">
      <summary className="link list-none no-underline hover:underline [&::-webkit-details-marker]:hidden">
        How this search ran
        <span className="group-open:hidden">
          <Chevron open={false} />
        </span>
        <span className="hidden group-open:inline">
          <Chevron open />
        </span>
      </summary>
      <p className="note mt-1 mb-5 max-w-xl">
        Each agent does one part, using fixed rules. Transportation and Budget work at the same time.{" "}
        {notes
          ? "An AI model wrote only the notes marked as AI. It didn’t choose or rank any home."
          : "No AI wrote any of these results."}
      </p>
      <AgentActivity runs={runs} />
    </details>
  );
}
