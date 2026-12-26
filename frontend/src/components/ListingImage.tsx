import { useState } from "react";
import type { Listing } from "../types/api";
import { HomeDrawing } from "./Buildings";

/** A permitted, credited photo when the source supplied one; otherwise a drawing that says so. */
export function ListingImage({ listing }: { listing: Listing }) {
  const [failed, setFailed] = useState(false);
  const photo = listing.image_url && !failed ? listing.image_url : null;
  return (
    <figure className="w-24 shrink-0 sm:w-44">
      <div className="aspect-square overflow-hidden rounded-control sm:aspect-[4/3]">
        {photo ? (
          <img
            src={photo}
            alt={`Photo of ${listing.title}`}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="size-full object-cover"
            onError={() => setFailed(true)}
          />
        ) : (
          <HomeDrawing type={listing.housing_type} seed={listing.id} />
        )}
      </div>
      <figcaption className="mt-1.5 text-xs text-muted wrap-anywhere">
        {photo ? `Photo: ${listing.image_attribution}` : "Drawing, no photo"}
      </figcaption>
    </figure>
  );
}
