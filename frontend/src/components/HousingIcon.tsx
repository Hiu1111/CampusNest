import type { HousingType } from "../types/api";

const PATHS: Record<HousingType, string> = {
  // bed
  private_room: "M5 25V9M5 21h22v4M27 21v-3a4 4 0 0 0-4-4H13v7M9 17.5a1.5 1.5 0 1 0 0-.01",
  // single house
  studio: "M5 15.5 16 7l11 8.5M8 14v12h16V14M13.5 26v-6h5v6",
  // block of flats
  shared_apartment: "M7 26V7h18v19M4 26h24M12 12h2M18 12h2M12 17h2M18 17h2M14 26v-4h4v4",
  // house with a door and window
  entire_home: "M4 16 16 6l12 10M7 14v12h18V14M10.5 26v-7h4v7M18.5 18.5h3v3h-3z",
};

/** Neutral placeholder: listings have no photos. The type is also given as text. */
export function HousingIcon({ type }: { type: HousingType }) {
  return (
    <div aria-hidden="true" className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-mist text-forest sm:size-16">
      <svg viewBox="0 0 32 32" className="size-8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={PATHS[type]} />
      </svg>
    </div>
  );
}
