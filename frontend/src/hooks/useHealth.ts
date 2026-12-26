import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { fetchHealth } from "../lib/api";
import type { Health } from "../types/api";

/** The listing source and whether AI is on, or null until the server answers. Retries on navigation. */
export function useHealth(): Health | null {
  const [health, setHealth] = useState<Health | null>(null);
  const { key } = useLocation();

  useEffect(() => {
    if (health) return;
    const controller = new AbortController();
    fetchHealth(controller.signal).then(
      (answer) => {
        if (!controller.signal.aborted) setHealth(answer);
      },
      () => {}, // Pages report their own connection errors.
    );
    return () => controller.abort();
  }, [health, key]);

  return health;
}
