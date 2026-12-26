import type { ReactNode } from "react";
import type { HousingType } from "../types/api";

const TONES = [
  { wall: "#8c5a44", roof: "#6d4333", pane: "#5e3a2c" }, // brick
  { wall: "#5c6b66", roof: "#46534f", pane: "#3c4844" }, // slate
  { wall: "#b39a72", roof: "#8f7a57", pane: "#7a6848" }, // sandstone
  { wall: "#1f4f3b", roof: "#163a2b", pane: "#163a2b" }, // forest
] as const;

interface BuildingProps {
  x: number;
  width: number;
  floors: number;
  columns: number;
  tone: number;
  lit?: (floor: number, column: number) => boolean;
  gable?: boolean;
  /** Fades in the lit windows. */
  animate?: boolean;
}

const FLOOR = 26;
const GROUND = 150;

/** A front view of a building. Stands on y = 150. */
function Building({ x, width, floors, columns, tone, lit, gable, animate }: BuildingProps) {
  const { wall, roof, pane } = TONES[tone % TONES.length]!;
  const height = floors * FLOOR + 10;
  const top = GROUND - height;
  const cell = width / columns;
  const windows: ReactNode[] = [];
  for (let floor = 0; floor < floors; floor++)
    for (let column = 0; column < columns; column++) {
      const isDoor = floor === 0 && column === 0;
      const on = !isDoor && lit?.(floor, column);
      const left = x + column * cell + cell / 2 - 5;
      const y = GROUND - (floor + 1) * FLOOR + (isDoor ? 6 : 4);
      windows.push(
        <g key={`${floor}-${column}`}>
          <rect
            x={left}
            y={y}
            width={10}
            height={isDoor ? 20 : 14}
            fill={on ? "var(--color-lamp)" : pane}
            className={on && animate ? "animate-lamp" : undefined}
          />
          {!isDoor && <rect x={left - 1.5} y={y + 14} width={13} height={1.5} fill={roof} />}
        </g>,
      );
    }
  return (
    <g>
      <rect x={x} y={top} width={width} height={height} fill={wall} />
      {gable ? (
        <path d={`M${x - 5} ${top}h${width + 10}L${x + width / 2} ${top - 26}z`} fill={roof} />
      ) : (
        <rect x={x - 3} y={top - 5} width={width + 6} height={6} fill={roof} />
      )}
      {windows}
    </g>
  );
}

/** A small stable number, so a home always gets the same drawing. */
const seedOf = (text: string) => [...text].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7);

/** Stands in for a photo. The lit windows show what the rent covers, not the real building. */
export function HomeDrawing({ type, seed }: { type: HousingType; seed: string }) {
  const n = seedOf(seed);
  const tone = n % 3;
  const floors = 3 + (n % 2);
  const column = 1 + (n % 2);
  const floor = 1 + (n % (floors - 1));
  return (
    <svg aria-hidden="true" viewBox="0 0 200 150" preserveAspectRatio="xMidYMax slice" className="size-full bg-[#e6e4d8]">
      <g opacity=".22">
        <Building x={-22} width={66} floors={4 - (n % 2)} columns={3} tone={1} />
        <Building x={156} width={70} floors={3 + (n % 2)} columns={3} tone={1} />
      </g>
      {type === "entire_home" ? (
        <Building x={58} width={84} floors={2} columns={3} tone={tone} gable lit={() => true} />
      ) : (
        <Building
          x={54}
          width={92}
          floors={floors}
          columns={4}
          tone={tone}
          lit={(f, c) =>
            type === "shared_apartment"
              ? f === floor
              : type === "studio"
                ? f === floor && (c === column || c === column + 1)
                : f === floor && c === column
          }
        />
      )}
      <rect y={148} width={200} height={2} fill="#23272a" />
    </svg>
  );
}

/** The homepage street. It stands on the top edge of the search panel. One window is lit. */
export function Street({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 2 420 148" preserveAspectRatio="xMaxYMax meet" className={className}>
      <Building x={6} width={62} floors={2} columns={3} tone={2} gable />
      <Building x={76} width={70} floors={4} columns={3} tone={0} />
      <Building x={150} width={92} floors={3} columns={4} tone={1} />
      <Building x={246} width={74} floors={5} columns={3} tone={3} animate lit={(f, c) => f === 3 && c === 1} />
      <Building x={328} width={84} floors={3} columns={4} tone={2} />
    </svg>
  );
}
