import { useState } from "react";
import { AREA_RADIUS_METERS, PLAIN_ATTRIBUTION, tileUrl } from "../lib/map";
import type { Listing } from "../types/api";

type Place = Pick<Listing, "latitude" | "longitude" | "location_precision">;

/** A permitted, credited photo when the source supplied one. Otherwise a map of the spot, which says so. */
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
          <SpotMap place={listing} />
        )}
      </div>
      <figcaption className="mt-1.5 text-xs text-muted wrap-anywhere">
        {photo ? `Photo: ${listing.image_attribution}` : listing.latitude === null ? "No photo" : `No photo. Map ${PLAIN_ATTRIBUTION}`}
      </figcaption>
    </figure>
  );
}

const ZOOM = 13;
const TILE = 256;
const EARTH_METERS = 40_075_017; // around the equator
const HALF_WIDTH = 90; // enough for the widest place this is shown
const HALF_HEIGHT = 75;

/** A still map centered on a home, or on its neighborhood when that’s all we know. The address beside it says the same thing in words. */
export function SpotMap({ place }: { place: Place | undefined }) {
  if (!place || place.latitude === null || place.longitude === null)
    return <div aria-hidden="true" className="size-full bg-mist" />;
  const scale = TILE * 2 ** ZOOM;
  const latitude = (place.latitude * Math.PI) / 180;
  const x = ((place.longitude + 180) / 360) * scale;
  const y = ((1 - Math.log(Math.tan(latitude) + 1 / Math.cos(latitude)) / Math.PI) / 2) * scale;
  const across = (2 * AREA_RADIUS_METERS * scale) / (EARTH_METERS * Math.cos(latitude));
  const tiles = [];
  for (let col = Math.floor((x - HALF_WIDTH) / TILE); col <= Math.floor((x + HALF_WIDTH) / TILE); col++)
    for (let row = Math.floor((y - HALF_HEIGHT) / TILE); row <= Math.floor((y + HALF_HEIGHT) / TILE); row++)
      tiles.push({ col, row });
  return (
    <div aria-hidden="true" className="spot-map relative size-full overflow-hidden bg-mist">
      {tiles.map(({ col, row }) => (
        <img
          key={`${col}/${row}`}
          src={tileUrl(ZOOM, col, row)}
          alt=""
          width={TILE}
          height={TILE}
          loading="lazy"
          className="absolute max-w-none"
          style={{ left: `calc(50% + ${Math.round(col * TILE - x)}px)`, top: `calc(50% + ${Math.round(row * TILE - y)}px)` }}
        />
      ))}
      {place.location_precision === "exact" ? (
        <span className="absolute top-1/2 left-1/2 size-4 -translate-1/2 rounded-full border-[3px] border-white bg-forest shadow-float" />
      ) : (
        <span
          className="absolute top-1/2 left-1/2 -translate-1/2 rounded-full border-2 border-forest bg-forest/20"
          style={{ width: across, height: across }}
        />
      )}
    </div>
  );
}
