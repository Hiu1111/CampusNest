import { outsideSearches } from "../lib/outbound";
import type { Campus, SearchPreferences } from "../types/api";

/** Searches to open elsewhere. Kept apart from our results, which these are not. */
export function MoreListings({ campus, filters }: { campus: Campus; filters: SearchPreferences }) {
  return (
    <section aria-labelledby="more-listings">
      <h2 id="more-listings" className="heading">
        Find more listings
      </h2>
      <p className="note mt-0.5 max-w-[42rem]">
        These open searches on other websites. CampusNest hasn’t checked anything they show, and none of it is
        counted in the results here.
      </p>
      <ul className="mt-2 border-t border-line">
        {outsideSearches(campus, filters).map((s) => (
          <li key={s.site} className="border-b border-line">
            <a
              href={s.url}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="group flex min-h-14 items-center justify-between gap-4 py-2.5"
            >
              <span>
                <span className="block font-semibold group-hover:underline">Search {s.site}</span>
                <span className="note block">{s.about}</span>
              </span>
              <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0 fill-none stroke-muted" strokeWidth="1.6">
                <path d="M6 3h7v7M13 3 4 12" />
              </svg>
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </li>
        ))}
      </ul>
      <p className="note mt-2">
        Before you pay anything, see the home or a live video of it, and check who owns it.
      </p>
    </section>
  );
}
