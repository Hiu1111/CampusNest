import type { AgentName, AgentRun } from "../types/api";

export const AGENTS: { name: AgentName; label: string }[] = [
  { name: "campus", label: "Campus" },
  { name: "housing", label: "Housing" },
  { name: "transportation", label: "Transportation" },
  { name: "budget", label: "Budget" },
  { name: "recommendation", label: "Recommendation" },
];

const STATUS: Record<AgentRun["status"] | "waiting", { mark: string; text: string; look: string }> = {
  waiting: { mark: "", text: "Waiting", look: "border-line text-muted" },
  running: { mark: "", text: "Working", look: "animate-pulse border-forest bg-forest/40" },
  completed: { mark: "✓", text: "Done", look: "border-forest bg-forest text-white" },
  partial: { mark: "!", text: "Done with a problem", look: "border-demo-ink bg-demo text-demo-ink" },
  failed: { mark: "×", text: "Failed", look: "border-danger bg-danger text-white" },
  skipped: { mark: "–", text: "Skipped", look: "border-field text-muted" },
};

/** What each agent reported in this search. Shows nothing the server didn't send. */
export function AgentActivity({ runs }: { runs: AgentRun[] }) {
  return (
    <ol className="grid gap-3">
      {AGENTS.map(({ name, label }) => {
        const run = runs.find((r) => r.agent === name);
        const status = STATUS[run?.status ?? "waiting"];
        return (
          <li key={name} className="flex gap-3">
            <span
              aria-hidden="true"
              className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold leading-none ${status.look}`}
            >
              {status.mark}
            </span>
            <div className="min-w-0">
              <p>
                <span className="font-semibold">{label} Agent</span>{" "}
                <span className="text-sm text-muted">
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
    <details className="mt-6 border-t border-line pt-3">
      <summary className="flex min-h-11 w-fit items-center rounded font-semibold text-forest underline">
        How this search ran
      </summary>
      <p className="mb-4 mt-1 max-w-xl text-sm text-muted">
        Each agent does one part, using fixed rules. Transportation and Budget work at the same time.{" "}
        {notes
          ? "An AI model wrote only the notes marked as AI. It didn’t choose or rank any home."
          : "No AI wrote any of these results."}
      </p>
      <AgentActivity runs={runs} />
    </details>
  );
}
