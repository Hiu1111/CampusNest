import { useEffect, useRef, useState, type ReactNode } from "react";
import { money, plural } from "../lib/format";
import { Chevron } from "./ui";
import {
  BASES,
  BEDROOM_CHOICES,
  BUDGET_MAX,
  BUDGET_MIN,
  COMMUTE_MAX,
  COMMUTE_MIN,
  COMMUTE_STEP,
  HOUSING_TYPES,
  PRIORITIES,
  ROOMMATES,
  TRAVEL_MODES,
  parseBudget,
  type FormValues,
} from "../lib/preferences";

interface Props {
  values: FormValues;
  onChange: (values: FormValues) => void;
}

const SETTLE_MS = 400;

/** Edits the live search. Changes apply once the user pauses, so typing doesn't spam the server. */
export function FilterBar({ values, onChange }: Props) {
  const [draft, setDraft] = useState(values);
  const [open, setOpen] = useState(false); // phones only; wide screens show every filter
  const applied = useRef(JSON.stringify(values));
  const incoming = JSON.stringify(values);
  const latest = useRef(onChange);
  latest.current = onChange;

  // Follow outside changes, such as the Back button.
  useEffect(() => {
    if (incoming === applied.current) return;
    applied.current = incoming;
    setDraft(JSON.parse(incoming) as FormValues);
  }, [incoming]);

  const people = Number(draft.roommates) + 1;
  const budgetOk = parseBudget(draft.budget) !== null;
  useEffect(() => {
    const next = JSON.stringify(draft);
    if (!budgetOk || next === applied.current) return;
    const timer = setTimeout(() => {
      applied.current = next;
      latest.current(draft);
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [draft, budgetOk]);

  const update = (change: Partial<FormValues>) => setDraft((d) => ({ ...d, ...change }));

  return (
    <section
      aria-label="Filters"
      className={`top-0 z-20 border-b border-line bg-card lg:sticky ${open ? "" : "sticky"}`}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls="filters"
        className="flex h-(--filters) w-full items-center gap-3 px-4 text-left sm:px-6 lg:hidden"
        onClick={() => setOpen(!open)}
      >
        <span className="min-w-0 flex-1 truncate text-[0.9375rem]">
          <span className="font-semibold">
            {`${Number(draft.budget) ? money(Number(draft.budget) * 100) : "No budget"}, ${draft.commute} min`}
          </span>{" "}
          <span className="text-muted">
            {labelOf(TRAVEL_MODES, draft.mode).toLowerCase()}
            {people > 1 && `, ${plural(people - 1, "roommate", "roommates")}`}
          </span>
        </span>
        <span className="inline-flex items-center font-semibold text-forest">
          Filters
          <Chevron open={open} />
        </span>
      </button>
      <div
        id="filters"
        className={`${open ? "grid" : "hidden"} grid-cols-2 gap-x-4 gap-y-3 px-4 pt-1 pb-4 sm:grid-cols-3 sm:px-6 lg:grid lg:h-(--filters) lg:grid-cols-7 lg:items-center lg:gap-x-3 xl:gap-x-4 lg:py-0 lg:max-xl:[&_select]:pl-2.5 lg:max-xl:[&_select]:text-sm`}
      >
      <Field id="f-budget" label={people > 1 ? "Budget for you" : "Budget per month"}>
        <div className="relative">
          <span aria-hidden="true" className="absolute inset-y-0 left-3 flex items-center text-muted">
            $
          </span>
          <input
            id="f-budget"
            className="field pl-7"
            inputMode="numeric"
            autoComplete="off"
            value={draft.budget}
            aria-invalid={!budgetOk}
            aria-describedby={budgetOk ? undefined : "f-budget-error"}
            onChange={(e) => update({ budget: e.target.value.replace(/[$,\s]/g, "") })}
          />
        </div>
        {!budgetOk && (
          <p id="f-budget-error" className="mt-1 text-sm font-semibold text-danger lg:absolute lg:rounded-control lg:bg-card lg:px-2 lg:py-1 lg:shadow-float">
            ${BUDGET_MIN} to ${BUDGET_MAX.toLocaleString("en-US")}
          </p>
        )}
      </Field>
      <Choice id="f-roommates" label="Roommates" options={ROOMMATES} value={draft.roommates} onChange={(roommates) => update({ roommates })} />
      {people > 1 && (
        // On wide screens this is set on the search page, where there's room to explain it.
        <div className="lg:hidden">
          <Choice id="f-bedroom" label="Bedrooms" options={BEDROOM_CHOICES} value={draft.bedroom} onChange={(bedroom) => update({ bedroom })} />
        </div>
      )}
      <Field id="f-commute" label="Commute" value={`${draft.commute} min`}>
        <input
          id="f-commute"
          type="range"
          className="block h-11 w-full accent-forest"
          min={COMMUTE_MIN}
          max={COMMUTE_MAX}
          step={COMMUTE_STEP}
          value={draft.commute}
          aria-valuetext={`${draft.commute} minutes or less`}
          onChange={(e) => update({ commute: Number(e.target.value) })}
        />
      </Field>
      <Choice id="f-mode" label="Travel by" options={TRAVEL_MODES} value={draft.mode} onChange={(mode) => update({ mode })} />
      <Choice id="f-type" label="Housing type" options={HOUSING_TYPES} value={draft.type} onChange={(type) => update({ type })} />
      <Choice id="f-basis" label="Budget covers" options={BASES} value={draft.basis} onChange={(basis) => update({ basis })} />
      <Choice id="f-priority" label="What matters more" options={PRIORITIES} value={draft.priority} onChange={(priority) => update({ priority })} />
      </div>
    </section>
  );
}

function Field(props: { id: string; label: string; value?: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-1 flex justify-between gap-2 text-sm">
        <label htmlFor={props.id} className="font-semibold">
          {props.label}
        </label>
        {props.value && <span className="font-semibold">{props.value}</span>}
      </div>
      {props.children}
    </div>
  );
}

function Choice<T extends string>(props: {
  id: string;
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <Field id={props.id} label={props.label}>
      <select
        id={props.id}
        className="field"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value as T)}
      >
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

const labelOf = <T extends string>(options: { value: T; label: string }[], value: T) =>
  options.find((o) => o.value === value)!.label;
