import type { ReactNode } from "react";
import type { Listing } from "../types/api";
import { Dialog } from "./Dialog";
import { SpotMap } from "./ListingImage";

export interface Column {
  id: string;
  title: string;
  area: string;
  place: Listing | undefined;
}

export interface Group {
  title: string;
  /** One cell for each column. */
  rows: { label: string; cells: ReactNode[] }[];
}

export function ComparisonTable(props: { columns: Column[]; groups: Group[]; onClose: () => void; onRemove: (id: string) => void }) {
  const { columns, groups } = props;
  const style = { gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` };
  return (
    <Dialog title="Compare homes" onClose={props.onClose} width="sm:w-[min(68rem,94vw)]">
      {/* On phones each detail's name sits above its values, so nothing scrolls sideways. The
          roles keep it a table for screen readers, which grid layout can undo. */}
      <table role="table" className="w-full border-collapse text-left text-[0.9375rem] max-sm:block sm:table-fixed">
        <thead role="rowgroup" className="max-sm:block">
          <tr role="row" className={ROW} style={style}>
            <th role="columnheader" scope="col" className="max-sm:sr-only sm:w-44">
              <span className="sr-only">Detail</span>
            </th>
            {columns.map((c) => (
              <th key={c.id} role="columnheader" scope="col" className={`${CELL} pt-4 font-normal`}>
                <div aria-hidden="true" className="mb-3 aspect-[4/3] max-w-40 overflow-hidden rounded-control">
                  <SpotMap place={c.place} />
                </div>
                <span className="block leading-snug font-semibold wrap-anywhere">{c.title}</span>
                <span className="note mt-0.5 block leading-snug">{c.area}</span>
                <button type="button" className="link text-sm" onClick={() => props.onRemove(c.id)}>
                  Remove <span className="sr-only">{c.title}</span>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        {groups.map((group) => (
          <tbody key={group.title} role="rowgroup" className="border-t-2 border-ink max-sm:block">
            {group.rows.map((row, i) => (
              <tr key={row.label} role="row" className={`${ROW} ${i > 0 ? "border-t border-line" : ""}`} style={style}>
                <th
                  role="rowheader"
                  scope="row"
                  className="text-sm font-semibold max-sm:col-span-full max-sm:px-2 max-sm:pt-2.5 max-sm:text-muted sm:py-3 sm:pr-3 sm:pl-6"
                >
                  {row.label}
                </th>
                {row.cells.map((cell, n) => (
                  <td key={columns[n]!.id} role="cell" className={`${CELL} wrap-anywhere`}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </Dialog>
  );
}

const ROW = "align-top max-sm:grid max-sm:px-2";
const CELL = "px-2 py-3 max-sm:pt-1 max-sm:pb-3 sm:px-3";

export function Small({ children }: { children: ReactNode }) {
  return <span className="note block leading-snug">{children}</span>;
}
