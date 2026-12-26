import { useState } from "react";
import type { Listing } from "../types/api";
import { HousingIcon } from "./HousingIcon";

/** A permitted, credited photo when the source supplied one; otherwise a neutral icon. */
export function ListingImage({ listing }: { listing: Listing }) {
  const [failed, setFailed] = useState(false);
  if (!listing.image_url || failed) return <HousingIcon type={listing.housing_type} />;
  return (
    <figure className="w-24 shrink-0 sm:w-32">
      <img
        src={listing.image_url}
        alt={`Photo of ${listing.title}`}
        loading="lazy"
        referrerPolicy="no-referrer"
        className="aspect-square w-full rounded-xl object-cover"
        onError={() => setFailed(true)}
      />
      <figcaption className="mt-1 text-xs text-muted wrap-anywhere">
        Photo: {listing.image_attribution}
      </figcaption>
    </figure>
  );
}
