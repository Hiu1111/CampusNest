import { addressSearch } from "../lib/outbound";
import type { Listing } from "../types/api";

/** For homes whose source gives no link. It finds pages about the address, which may be old or unrelated. */
export function AddressSearch({ listing, explain = false }: { listing: Listing; explain?: boolean }) {
  const url = addressSearch(listing);
  if (!url) return null;
  return (
    <>
      <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="link text-[0.9375rem]">
        Search Google for this address
        <span className="sr-only"> ({listing.title}, opens in a new tab)</span>
      </a>
      {explain && (
        <span className="note block">
          We don’t have the original listing. What Google finds may be old or for another unit, and we haven’t
          checked it.
        </span>
      )}
    </>
  );
}
