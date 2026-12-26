import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { BrowseCampuses } from "../components/BrowseCampuses";
import { CampusPicker } from "../components/CampusPicker";
import { ChoiceGroup } from "../components/ChoiceGroup";
import { DescribeSearch } from "../components/DescribeSearch";
import { RecentSearches } from "../components/RecentSearches";
import { Chevron } from "../components/ui";
import { fetchCampuses } from "../lib/api";
import { HERO } from "../lib/campuses";
import { todayIso } from "../lib/format";
import {
  BASES,
  BUDGET_MAX,
  BUDGET_MIN,
  COMMUTE_MAX,
  COMMUTE_MIN,
  COMMUTE_STEP,
  DEFAULT_FORM,
  HOUSING_TYPES,
  MAX_BEDROOMS,
  PRIORITIES,
  TRAVEL_MODES,
  parseBudget,
  toFormValues,
  toSearchParams,
  type FormValues,
} from "../lib/preferences";
import type { Campus, DescribedPreferences, SourceKind } from "../types/api";

const usesMore = (f: FormValues) =>
  Boolean(f.moveIn || f.bedrooms) || f.basis !== DEFAULT_FORM.basis || f.priority !== DEFAULT_FORM.priority;

type Errors = Partial<Record<"campus" | "budget" | "moveIn", string>>;

export function SearchPage({ mode, aiEnabled }: { mode: SourceKind | null; aiEnabled: boolean | null }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const campusId = params.get("campus");
  const [form, setForm] = useState(() => toFormValues(params));
  const [campus, setCampus] = useState<Campus | null>(null);
  // The address already says which campus. Only its name is on the way from the server.
  const [restoring, setRestoring] = useState(Boolean(campusId));
  const [errors, setErrors] = useState<Errors>({});
  // Open from the start when a hidden setting isn't at its default.
  const [more, setMore] = useState(() => usesMore(toFormValues(params)));
  const [describing, setDescribing] = useState(false);
  const campusRef = useRef<HTMLInputElement>(null);
  const budgetRef = useRef<HTMLInputElement>(null);
  const moveInRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = "Find student housing | CampusNest";
  }, []);

  // Restore the campus when the user comes back to edit a search.
  useEffect(() => {
    if (!campusId || !restoring) return;
    const controller = new AbortController();
    fetchCampuses("", controller.signal).then(
      ({ candidates }) => {
        if (controller.signal.aborted) return;
        const previous = candidates.find((c) => c.id === campusId);
        if (previous) setCampus(previous);
        setRestoring(false);
      },
      () => {
        // The picker comes back empty and the user can choose again.
        if (!controller.signal.aborted) setRestoring(false);
      },
    );
    return () => controller.abort();
  }, [campusId, restoring]);

  function update(change: Partial<FormValues>) {
    setForm((current) => ({ ...current, ...change }));
  }

  /** Changes only what the description stated. Everything else stays as it was. */
  function fillIn(read: DescribedPreferences) {
    const [only] = read.campuses;
    if (read.campuses.length > 0) {
      setCampus(read.campuses.length === 1 ? only! : null);
      setRestoring(false);
    }
    const change: Partial<FormValues> = {};
    if (read.max_monthly_budget_cents !== null) change.budget = String(read.max_monthly_budget_cents / 100);
    if (read.max_commute_minutes !== null) change.commute = read.max_commute_minutes;
    if (read.travel_mode) change.mode = read.travel_mode;
    if (read.housing_type) change.type = read.housing_type;
    if (read.move_in_date) change.moveIn = read.move_in_date;
    if (read.min_bedrooms !== null) change.bedrooms = String(read.min_bedrooms);
    if (read.budget_basis) change.basis = read.budget_basis;
    if (read.priority) change.priority = read.priority;
    update(change);
    if (usesMore({ ...form, ...change })) setMore(true);
    setErrors({});
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const found: Errors = {};
    const chosen = campus?.id ?? (restoring ? campusId : null);
    if (!chosen) found.campus = "Choose a campus from the list.";
    if (parseBudget(form.budget) === null)
      found.budget = `Enter a whole dollar amount from $${BUDGET_MIN} to $${BUDGET_MAX.toLocaleString("en-US")}.`;
    if (moveInRef.current?.validity.badInput) found.moveIn = "Enter a complete date, or clear it.";
    else if (form.moveIn && form.moveIn < todayIso()) found.moveIn = "Choose today or a later date.";
    setErrors(found);

    if (found.campus) campusRef.current?.focus();
    else if (found.budget) budgetRef.current?.focus();
    else if (found.moveIn) {
      setMore(true);
      requestAnimationFrame(() => moveInRef.current?.focus());
    }
    else if (chosen) {
      const next = toSearchParams(chosen, form);
      // Save the choices on this history entry so the Back button restores them.
      navigate(`/?${next}`, { replace: true });
      navigate(`/results?${next}`);
    }
  }

  // Browsing keeps the filters. An unfinished budget falls back to the starting one.
  const browse = (id: string) =>
    `/results?${toSearchParams(id, parseBudget(form.budget) === null ? { ...form, budget: DEFAULT_FORM.budget } : form)}`;

  return (
    <>
      <div className="relative isolate bg-ink">
        <picture>
          <source media="(max-width: 40rem)" srcSet={HERO.small} />
          <img src={HERO.large} alt="" fetchPriority="high" className="absolute inset-0 -z-10 size-full object-cover" />
        </picture>
        {/* Darkens the photo just enough to read the headline. */}
        <div className="absolute inset-0 -z-10 bg-linear-to-t from-black/75 via-black/45 to-black/10" />
        <div className="mx-auto max-w-7xl px-4 pt-28 pb-32 sm:px-6 sm:pt-52 sm:pb-40 lg:pt-64">
          <h1 className="font-display text-[3.25rem] leading-[0.98] tracking-[-0.03em] text-white sm:text-[5rem] lg:text-[6.25rem]">
            Find a home near campus
          </h1>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-4 sm:px-6">
      <form noValidate aria-label="Search" onSubmit={submit} className="relative z-10 -mt-22 rounded-panel bg-card shadow-float sm:-mt-26">
        <div className="grid gap-x-4 gap-y-4 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:p-6">
          <CampusPicker
            selected={campus}
            restoring={restoring}
            onSelect={(next) => {
              setCampus(next);
              setRestoring(false);
              setErrors((e) => ({ ...e, campus: undefined }));
              if (!next) requestAnimationFrame(() => campusRef.current?.focus());
            }}
            error={errors.campus}
            inputRef={campusRef}
          />
          <button type="submit" className="btn-primary min-h-15 text-lg max-sm:order-1 sm:mt-[1.625rem] sm:self-start sm:px-10">
            Search homes
          </button>
          <div className="grid grid-cols-2 items-start gap-3 sm:col-span-2 lg:grid-cols-4 lg:gap-4">
            <div>
              <label htmlFor="budget" className={LABEL}>
                Monthly budget
              </label>
              <div className="relative">
                <span aria-hidden="true" className="absolute inset-y-0 left-3 flex items-center text-muted">
                  $
                </span>
                <input
                  ref={budgetRef}
                  id="budget"
                  className="field pl-7"
                  inputMode="numeric"
                  autoComplete="off"
                  value={form.budget}
                  aria-invalid={Boolean(errors.budget)}
                  aria-describedby={`budget-hint${errors.budget ? " budget-error" : ""}`}
                  onChange={(e) => update({ budget: e.target.value.replace(/[$,\s]/g, "") })}
                />
              </div>
              <p id="budget-hint" className="sr-only">
                Has to cover {COVERS[form.basis]}.
              </p>
              {errors.budget && <Problem id="budget-error">{errors.budget}</Problem>}
            </div>
            <Choice id="type" label="Housing type" options={HOUSING_TYPES} value={form.type} onChange={(type) => update({ type })} />
            <Choice id="commute" label="Longest commute" options={COMMUTES} value={String(form.commute)} onChange={(commute) => update({ commute: Number(commute) })} />
            <Choice id="mode" label="Travel by" options={TRAVEL_MODES} value={form.mode} onChange={(mode) => update({ mode })} />
          </div>
          <div className="-my-2 flex flex-wrap gap-x-6 text-[0.9375rem] max-sm:order-2 sm:col-span-2">
            <Toggle open={more} controls="more-options" onClick={() => setMore(!more)}>
              More filters
            </Toggle>
            <Toggle open={describing} controls="describe-search" onClick={() => setDescribing(!describing)}>
              Describe it instead
            </Toggle>
          </div>
        </div>

        <div id="more-options" hidden={!more} className="border-t border-line px-4 py-5 sm:px-6">
          <div className="grid gap-5 lg:grid-cols-2">
            <ChoiceGroup
              legend="Your budget covers"
              name="basis"
              options={BASES}
              value={form.basis}
              onChange={(basis) => update({ basis })}
            />
            <ChoiceGroup
              legend="What matters more"
              name="priority"
              options={PRIORITIES}
              value={form.priority}
              onChange={(priority) => update({ priority })}
            />
            <div>
              <label htmlFor="move-in" className="mb-1.5 block text-sm font-semibold">
                Move-in date <span className="font-normal text-muted">(optional)</span>
              </label>
              <input
                ref={moveInRef}
                id="move-in"
                type="date"
                className="field"
                min={todayIso()}
                value={form.moveIn}
                aria-invalid={Boolean(errors.moveIn)}
                aria-describedby={errors.moveIn ? "move-in-error" : undefined}
                onChange={(e) => update({ moveIn: e.target.value })}
              />
              {errors.moveIn && <Problem id="move-in-error">{errors.moveIn}</Problem>}
            </div>
            <div>
              <label htmlFor="bedrooms" className="mb-1.5 block text-sm font-semibold">
                Minimum bedrooms <span className="font-normal text-muted">(optional)</span>
              </label>
              <select
                id="bedrooms"
                className="field"
                value={form.bedrooms}
                aria-describedby="bedrooms-hint"
                onChange={(e) => update({ bedrooms: e.target.value })}
              >
                <option value="">No minimum</option>
                {Array.from({ length: MAX_BEDROOMS }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n} or more
                  </option>
                ))}
              </select>
              <p id="bedrooms-hint" className="note mt-1.5">
                Counts bedrooms the rent covers. Studios count as none.
              </p>
            </div>
          </div>
        </div>

        <DescribeSearch hidden={!describing} aiEnabled={aiEnabled} onRead={fillIn} onCampus={setCampus} />
      </form>
      </div>

      <RecentSearches />
      <BrowseCampuses mode={mode} linkTo={browse} />
    </>
  );
}

const LABEL = "mb-1.5 block text-sm font-semibold";

const COMMUTES = Array.from({ length: (COMMUTE_MAX - COMMUTE_MIN) / COMMUTE_STEP + 1 }, (_, i) => {
  const minutes = COMMUTE_MIN + i * COMMUTE_STEP;
  return { value: String(minutes), label: `${minutes} min` };
});

function Choice<T extends string>(props: {
  id: string;
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div>
      <label htmlFor={props.id} className={LABEL}>
        {props.label}
      </label>
      <select id={props.id} className="field" value={props.value} onChange={(e) => props.onChange(e.target.value as T)}>
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function Toggle(props: { open: boolean; controls: string; onClick: () => void; children: string }) {
  return (
    <button type="button" aria-expanded={props.open} aria-controls={props.controls} className="link no-underline hover:underline" onClick={props.onClick}>
      {props.children}
      <Chevron open={props.open} />
    </button>
  );
}

const COVERS: Record<FormValues["basis"], string> = {
  rent_only: "rent only",
  rent_and_fees: "rent and required fees",
  with_utilities: "rent, required fees and utilities",
};

const Problem = ({ id, children }: { id: string; children: string }) => (
  <p id={id} className="mt-1 text-sm font-semibold text-danger">
    {children}
  </p>
);
