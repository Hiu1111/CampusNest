import { useEffect, useState } from "react";
import { ApiError, fetchCampuses } from "../lib/api";
import type { Campus } from "../types/api";

export type CampusSearchState =
  | { status: "idle" | "loading" }
  | { status: "ready"; candidates: Campus[]; total: number }
  | { status: "error"; message: string };

const DEBOUNCE_MS = 200;

export function useCampusSearch(query: string): CampusSearchState {
  const [state, setState] = useState<CampusSearchState>({ status: "idle" });
  const trimmed = query.trim();

  useEffect(() => {
    if (!trimmed) {
      setState({ status: "idle" });
      return;
    }
    const controller = new AbortController();
    setState({ status: "loading" });
    const timer = setTimeout(() => {
      fetchCampuses(trimmed, controller.signal).then(
        (data) => {
          if (!controller.signal.aborted) setState({ status: "ready", candidates: data.candidates, total: data.total });
        },
        (error: unknown) => {
          if (controller.signal.aborted) return;
          setState({
            status: "error",
            message: error instanceof ApiError ? error.message : "Campus search failed.",
          });
        },
      );
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed]);

  return state;
}
