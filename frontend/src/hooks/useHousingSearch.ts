import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, runSearch } from "../lib/api";
import type { AgentRun, SearchPreferences, SearchResponse } from "../types/api";

export type HousingSearchState =
  | { status: "loading" }
  | { status: "ready"; data: SearchResponse; refreshing: boolean }
  | { status: "error"; message: string };

export function useHousingSearch(preferences: SearchPreferences) {
  const [state, setState] = useState<HousingSearchState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  // What the agents have reported so far in the newest search.
  const [runs, setRuns] = useState<AgentRun[]>([]);
  // Compare by value so a re-render with equal preferences doesn't search again.
  const key = JSON.stringify(preferences);
  const stable = useMemo(() => JSON.parse(key) as SearchPreferences, [key]);

  useEffect(() => {
    const controller = new AbortController();
    setRuns([]);
    // Keep showing the old results while new filters load, so the page doesn't jump.
    setState((previous) =>
      previous.status === "ready" ? { ...previous, refreshing: true } : { status: "loading" },
    );
    const onAgent = (run: AgentRun) => {
      if (!controller.signal.aborted)
        setRuns((before) => [...before.filter((r) => r.agent !== run.agent), run]);
    };
    runSearch(stable, controller.signal, onAgent).then(
      (data) => {
        if (!controller.signal.aborted) setState({ status: "ready", data, refreshing: false });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: "error",
          message: error instanceof ApiError ? error.message : "The search failed.",
        });
      },
    );
    return () => controller.abort();
  }, [stable, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, runs, retry };
}
