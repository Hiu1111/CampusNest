import { useEffect, useState, type ReactNode } from "react";
import type { SourceKind } from "../types/api";

const SLOW_MS = 4000;

export function ModeNotice({ mode }: { mode: SourceKind | null }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (mode) return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, [mode]);

  if (!mode)
    return (
      // Holds the space, so the page doesn’t jump when the answer comes.
      <div role="status" className="min-h-[3.75rem] sm:min-h-9">
        {slow && (
          <Strip>
            Connecting to the server. If nobody has used it for a while, it can take about a minute to start.
          </Strip>
        )}
      </div>
    );
  if (mode === "demo")
    return (
      <aside aria-label="Demo notice" className="bg-demo text-demo-ink">
        <Strip>
          <strong>Demo — fictional data.</strong> Every home, price and commute time here is made up.
          Nothing shown can be rented.
        </Strip>
      </aside>
    );
  return (
    <aside aria-label="Data notice" className="border-b border-line bg-mist">
      <Strip>
        {mode === "rentcast" ? (
          <>
            <strong>Real listings from RentCast.</strong> We refresh them about once a week, so some
            may already be gone. CampusNest hasn’t verified them. Confirm everything with the lister.
          </>
        ) : (
          <>
            <strong>Imported listings.</strong> These come from files added by this site’s owner, not a
            live feed. Check the original listing before relying on a price or availability.
          </>
        )}
      </Strip>
    </aside>
  );
}

const Strip = ({ children }: { children: ReactNode }) => (
  <p className="px-4 py-2 text-sm leading-5 sm:px-6">{children}</p>
);
