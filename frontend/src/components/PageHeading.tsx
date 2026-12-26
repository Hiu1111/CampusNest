import { useEffect, useRef, type ReactNode } from "react";

/** Takes focus when it appears, so keyboard and screen reader users follow the page change. */
export function PageHeading({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <h1 ref={ref} tabIndex={-1} className="text-3xl font-bold tracking-tight sm:text-4xl">
      {children}
    </h1>
  );
}
