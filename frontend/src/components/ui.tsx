import { useEffect, useRef, type ReactNode } from "react";
import type { SourceKind } from "../types/api";

/** Takes focus when it appears, so keyboard and screen reader users follow the page change. */
export function PageHeading({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <h1 ref={ref} tabIndex={-1} className="title">
      {children}
    </h1>
  );
}

/** Where a home's details come from. Fictional homes always say so. */
export function SourceLabel({ kind, name, live = "Real listing from RentCast" }: { kind: SourceKind; name: string; live?: string }) {
  return (
    <span
      className={`inline-block text-xs font-semibold ${kind === "demo" ? "bg-demo px-1.5 py-0.5 text-demo-ink" : "text-muted"}`}
    >
      {kind === "demo" ? "Demo — fictional data" : kind === "rentcast" ? live : `Imported from ${name}`}
    </span>
  );
}

/** How much of the student's own limit a home uses. The words beside it carry the same facts. */
export function LimitLine({ used, of, limit }: { used: number | null; of: number; limit: string }) {
  const share = used === null ? 0 : Math.min(1, Math.max(0, used / of));
  return (
    <span aria-hidden="true" className="my-1.5 flex items-center gap-2 text-xs text-muted">
    <span className="relative block h-1 flex-1">
      {used === null ? (
        <span className="absolute inset-x-0 top-0.5 border-t border-dashed border-field" />
      ) : (
        <>
          <span className="absolute inset-0 bg-line" />
          <span className="absolute inset-y-0 left-0 bg-forest" style={{ width: `${share * 100}%` }} />
        </>
      )}
      <span className="absolute -top-0.5 right-0 h-2 w-0.5 bg-ink" />
    </span>
    {limit} limit
    </span>
  );
}

export const Chevron = ({ open }: { open: boolean }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 12 12"
    className={`ml-1.5 size-3 fill-none stroke-current transition-transform ${open ? "rotate-180" : ""}`}
    strokeWidth="1.8"
  >
    <path d="m2 4 4 4 4-4" />
  </svg>
);

export const SaveIcon = ({ saved }: { saved: boolean }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 16 16"
    className={`mr-1.5 size-4 stroke-current ${saved ? "fill-current" : "fill-none"}`}
    strokeWidth="1.6"
    strokeLinejoin="round"
  >
    <path d="M3.5 1.8h9v12.4L8 10.8l-4.5 3.4z" />
  </svg>
);
