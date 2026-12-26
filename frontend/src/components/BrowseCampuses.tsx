import { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router";
import { CAMPUSES } from "../lib/campuses";
import type { SourceKind } from "../types/api";

// Wide screens: rows of two, three and two, so no two rows line up.
const SPAN = ["sm:col-span-7", "sm:col-span-5", "sm:col-span-4", "sm:col-span-4", "sm:col-span-4", "sm:col-span-5", "sm:col-span-7"];

/** Opens a campus with the filters already set in the search panel. */
export function BrowseCampuses({ mode, linkTo }: { mode: SourceKind | null; linkTo: (campusId: string) => string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { hash, key } = useLocation();
  // The menu link leads here from any page.
  useEffect(() => {
    if (hash !== "#campuses") return;
    heading.current?.focus({ preventScroll: true });
    heading.current?.parentElement?.scrollIntoView();
  }, [hash, key]);

  return (
    <section id="campuses" aria-labelledby="campuses-title" className="mx-auto max-w-7xl scroll-mt-6 px-4 pt-16 sm:px-6 sm:pt-24">
      <h2 ref={heading} tabIndex={-1} id="campuses-title" className="outline-none font-display text-[2rem] leading-tight tracking-[-0.015em] sm:text-[2.75rem]">
        Browse by campus
      </h2>
      <ul className="mt-6 grid grid-cols-2 gap-x-4 gap-y-7 sm:mt-8 sm:grid-cols-12 sm:gap-x-6 sm:gap-y-10">
        {CAMPUSES.map((c, i) => (
          <li key={c.id} className={`${i === 0 ? "col-span-2" : ""} ${SPAN[i]}`}>
            <Link to={linkTo(c.id)} className="group block rounded-panel">
              <span className={`block overflow-hidden rounded-panel bg-mist ${i === 0 ? "aspect-[3/2]" : "aspect-square"} sm:aspect-auto ${SPAN[i] === "sm:col-span-4" ? "sm:h-56 lg:h-72" : "sm:h-64 lg:h-96"}`}>
                <img
                  src={c.photo.small}
                  srcSet={`${c.photo.small} 600w, ${c.photo.large} 1200w`}
                  sizes={i === 0 ? "(min-width: 40rem) 56vw, 100vw" : "(min-width: 40rem) 38vw, 50vw"}
                  alt={c.photo.shows}
                  loading="lazy"
                  className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                />
              </span>
              <span className="mt-3 block text-lg leading-snug font-semibold group-hover:underline underline-offset-4 sm:text-xl">
                {c.name}
              </span>
              <span className="mt-0.5 block text-sm text-muted sm:text-[0.9375rem]">
                {c.city}, {c.state}
                {mode === "demo" && !c.demo && ". No demo homes yet"}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
