import { useEffect, useState } from "react";
import { fetchHealth } from "../lib/api";
import type { Health } from "../types/api";

const RETRY_MS = 5000;

/** The listing source and whether AI is on, or null until the server answers. */
export function useHealth(): Health | null {
  const [health, setHealth] = useState<Health | null>(null);

  // Keeps asking: a free server that has been idle needs about a minute to start.
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const ask = () =>
      fetchHealth(controller.signal).then(
        (answer) => {
          if (!controller.signal.aborted) setHealth(answer);
        },
        () => {
          // Pages report their own connection errors.
          if (!controller.signal.aborted) timer = setTimeout(ask, RETRY_MS);
        },
      );
    void ask();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);

  return health;
}
