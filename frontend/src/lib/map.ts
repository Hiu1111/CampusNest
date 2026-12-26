export const TILE_URL: string =
  import.meta.env.VITE_MAP_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const ATTRIBUTION: string =
  import.meta.env.VITE_MAP_ATTRIBUTION ||
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
/** The credit without its links, for small captions. */
export const PLAIN_ATTRIBUTION = ATTRIBUTION.replace(/<[^>]*>/g, "").replace(/&copy;/g, "©");
/** How far an approximate location is drawn from its middle. */
export const AREA_RADIUS_METERS = 600;

export const tileUrl = (z: number, x: number, y: number) =>
  TILE_URL.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y)).replace("{s}", "a").replace("{r}", "");
