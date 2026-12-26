import type { SourceKind } from "../types/api";

export function ModeNotice({ mode }: { mode: SourceKind | null }) {
  // Holds the space, so the page doesn’t jump when the answer comes.
  if (!mode) return <div className="h-[4.75rem] sm:h-9" />;
  if (mode === "rentcast")
    return (
      <aside aria-label="Data notice" className="bg-mist">
        <p className="mx-auto max-w-6xl px-4 py-2 text-sm sm:px-6">
          <strong>Real listings from RentCast.</strong> We refresh them about once a week, so some
          may already be gone. CampusNest hasn’t verified them. Confirm everything with the lister.
        </p>
      </aside>
    );
  return mode === "demo" ? (
    <aside aria-label="Demo notice" className="bg-demo text-demo-ink">
      <p className="mx-auto max-w-6xl px-4 py-2 text-sm sm:px-6">
        <strong>Demo — fictional data.</strong> Every home, price and commute time here is made up.
        Nothing shown can be rented.
      </p>
    </aside>
  ) : (
    <aside aria-label="Data notice" className="bg-mist">
      <p className="mx-auto max-w-6xl px-4 py-2 text-sm sm:px-6">
        <strong>Imported listings.</strong> These come from files added by this site’s owner, not a
        live feed. Check the original listing before relying on a price or availability.
      </p>
    </aside>
  );
}
