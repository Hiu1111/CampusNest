import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { campusLabel, money } from "../lib/format";
import type { Campus, SearchResult } from "../types/api";

const TILE_URL =
  import.meta.env.VITE_MAP_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION =
  import.meta.env.VITE_MAP_ATTRIBUTION ||
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const MAX_ZOOM = 19;
const AREA_RADIUS_METERS = 600;

interface Props {
  campus: Campus;
  results: SearchResult[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const MAX_STEP_THROUGH = 5; // clicking through more homes than this one by one is no use
const PIN_SIZE = L.point(76, 36);

const located = (results: SearchResult[]) =>
  results.filter((r) => r.listing.latitude !== null && r.listing.longitude !== null);

/** Homes whose markers would cover each other at this zoom share one marker. */
function groupNearby(results: SearchResult[], map: L.Map): SearchResult[][] {
  const groups: { at: L.Point; homes: SearchResult[] }[] = [];
  for (const home of located(results)) {
    const at = map.project(position(home));
    const near = groups.find(
      (g) => Math.abs(g.at.x - at.x) < PIN_SIZE.x && Math.abs(g.at.y - at.y) < PIN_SIZE.y,
    );
    if (near) near.homes.push(home);
    else groups.push({ at, homes: [home] });
  }
  return groups.map((g) => g.homes);
}

const position = (result: SearchResult): L.LatLngTuple => [
  result.listing.latitude!,
  result.listing.longitude!,
];

export function MapPanel({ campus, results, selectedId, onSelect }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map>(null);
  const layer = useRef<L.LayerGroup>(null);
  const [tilesFailed, setTilesFailed] = useState(false);
  const [zoom, setZoom] = useState(0); // markers regroup when this changes
  const { id: campusId, latitude, longitude } = campus;
  const campusName = campusLabel(campus);

  useEffect(() => {
    const created = L.map(container.current!, { scrollWheelZoom: false }).setView(
      [latitude, longitude],
      13,
    );
    let loaded = false;
    L.tileLayer(TILE_URL, { maxZoom: MAX_ZOOM, attribution: ATTRIBUTION })
      .on("tileload", () => {
        loaded = true;
        setTilesFailed(false);
      })
      .on("tileerror", () => {
        if (!loaded) setTilesFailed(true);
      })
      .addTo(created);
    created.on("zoomend", () => setZoom(created.getZoom()));
    addMarker(created, [latitude, longitude], "campus-pin", "Campus", `${campusName} campus`);
    layer.current = L.layerGroup().addTo(created);
    map.current = created;
    // The map starts hidden on phones, so it has to measure itself again when shown.
    const observer = new ResizeObserver(() => created.invalidateSize());
    observer.observe(container.current!);
    return () => {
      observer.disconnect();
      created.remove();
      map.current = null;
    };
  }, [campusId, latitude, longitude, campusName]);

  // Frame the campus and every home whenever the set of homes changes. A hidden map has no
  // size to fit into, so on phones this waits until the map is first shown.
  const placed = located(results);
  const placesKey = [...new Set(placed.map((r) => position(r).join()))].sort().join("|");
  useEffect(() => {
    const points = placesKey
      ? placesKey.split("|").map((p) => p.split(",").map(Number) as L.LatLngTuple)
      : [];
    const target = map.current!;
    const frame = () => {
      if (target.getSize().x === 0) return;
      target.off("resize", frame);
      target.fitBounds(L.latLngBounds([[latitude, longitude], ...points]), {
        paddingTopLeft: [60, 70],
        paddingBottomRight: [60, 100], // the bottom may be off screen or under a button
        maxZoom: 15,
        animate: false,
      });
    };
    target.on("resize", frame);
    frame();
    return () => void target.off("resize", frame);
  }, [placesKey, latitude, longitude]);

  useEffect(() => {
    const group = layer.current!;
    group.clearLayers();
    for (const homes of groupNearby(results, map.current!)) {
      const index = homes.findIndex((r) => r.listing.id === selectedId);
      const selected = index >= 0;
      const area = homes[Math.max(index, 0)]!.listing.location_precision !== "exact";
      const shown = homes[Math.max(index, 0)]!;
      const price = money(shown.budget.known_recurring_cost_cents);
      const names = homes.map((r) => r.listing.title).join("; ");
      const bounds = L.latLngBounds(homes.map(position));
      const zoomsIn =
        homes.length > MAX_STEP_THROUGH &&
        !bounds.getSouthWest().equals(bounds.getNorthEast()) &&
        map.current!.getZoom() < MAX_ZOOM;
      const marker = addMarker(
        group,
        position(shown),
        `price-pin ${area ? "price-pin-area" : ""} ${selected ? "price-pin-selected" : ""}`,
        homes.length === 1
          ? price
          : selected
            ? `${price} (${index + 1} of ${homes.length})`
            : `${homes.length} homes`,
        `${zoomsIn ? `${homes.length} homes, zoom in to see them` : homes.length > 1 ? `${homes.length} homes: ${names}` : `${names}, ${price} a month`}${area ? ", approximate area" : ""}`,
        () => {
          if (zoomsIn)
            map.current!.fitBounds(bounds, { padding: [44, 44], maxZoom: MAX_ZOOM });
          // Clicking again on a shared marker moves to the next home there.
          else onSelect(homes[(index + 1) % homes.length]!.listing.id);
        },
      );
      marker.getElement()?.setAttribute("aria-pressed", String(selected));
      if (selected) {
        marker.setZIndexOffset(1000);
        if (area)
          L.circle(position(shown), {
            radius: AREA_RADIUS_METERS,
            color: "#1f4f3b",
            weight: 1.5,
            dashArray: "5 5",
            fillOpacity: 0.1,
            interactive: false,
          }).addTo(group);
      }
    }
  }, [results, selectedId, onSelect, campusId, zoom]);

  useEffect(() => {
    const chosen = results.find((r) => r.listing.id === selectedId);
    if (!chosen || chosen.listing.latitude === null) return;
    const target = map.current!;
    const reveal = () => {
      if (target.getSize().x === 0) return;
      target.off("resize", reveal);
      target.panInside(position(chosen), { paddingTopLeft: [60, 60], paddingBottomRight: [60, 200] });
    };
    target.on("resize", reveal);
    reveal();
    return () => void target.off("resize", reveal);
  }, [results, selectedId]);

  const anyArea = placed.some((r) => r.listing.location_precision !== "exact");
  const missing = results.length - placed.length;

  return (
    <section aria-label="Map" className="flex h-full flex-col-reverse bg-card lg:flex-col">
      <div ref={container} className="isolate min-h-0 w-full flex-1 bg-mist" />
      <div className="note border-line px-4 py-2 leading-snug max-lg:border-b lg:border-t">
        {tilesFailed && (
          <p role="status" className="font-semibold text-ink">
            The map background didn’t load. The markers still show where homes are.
          </p>
        )}
        {anyArea && <p>Dashed markers show the middle of a neighborhood, not the home itself.</p>}
        {missing > 0 && (
          <p>
            {missing} {missing === 1 ? "home isn’t" : "homes aren’t"} on the map because the source
            gave no coordinates.
          </p>
        )}
        {!anyArea && missing === 0 && <p>Select a marker to see that home in the list.</p>}
      </div>
    </section>
  );
}

function addMarker(
  target: L.Map | L.LayerGroup,
  at: L.LatLngTuple,
  className: string,
  text: string,
  name: string,
  onClick?: () => void,
): L.Marker {
  const label = document.createElement("span"); // text, never HTML: names come from imports
  label.textContent = text;
  const marker = L.marker(at, {
    icon: L.divIcon({ className, html: label, iconSize: undefined }),
    interactive: Boolean(onClick),
    keyboard: Boolean(onClick),
    riseOnHover: true,
    zIndexOffset: onClick ? 0 : -1000, // the campus label never covers a home
  }).addTo(target);
  const element = marker.getElement();
  element?.setAttribute("aria-label", name);
  if (!onClick) {
    element?.setAttribute("role", "img");
    return marker;
  }
  element?.setAttribute("role", "button");
  marker.on("click", onClick);
  marker.on("keydown", ({ originalEvent }) => {
    if (originalEvent.key !== "Enter" && originalEvent.key !== " ") return;
    originalEvent.preventDefault();
    onClick();
  });
  return marker;
}
