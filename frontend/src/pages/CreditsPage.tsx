import { useEffect } from "react";
import { PageHeading } from "../components/ui";
import { CAMPUSES, HERO } from "../lib/campuses";

export function CreditsPage() {
  useEffect(() => {
    document.title = "Photo credits | CampusNest";
  }, []);
  return (
    <div className="page">
      <PageHeading>Photo credits</PageHeading>
      <p className="mt-3 max-w-2xl text-muted">
        These photos show campuses and neighborhoods, never a home for rent. We cropped and resized them, and
        softened the colors of the first one. Each keeps its own license.
      </p>
      <ul className="mt-8 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
        {[HERO, ...CAMPUSES.map((c) => c.photo)].map((p) => (
          <li key={p.source}>
            <img src={p.small} alt="" loading="lazy" className="aspect-[3/2] w-full rounded-control object-cover" />
            <p className="mt-2 font-semibold">{p.shows}</p>
            <p className="note">
              By {p.author},{" "}
              <a className="underline" href={p.license.url}>
                {p.license.name}
              </a>
            </p>
            <a className="link text-sm" href={p.source}>
              Original photo <span className="sr-only">of {p.shows}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
