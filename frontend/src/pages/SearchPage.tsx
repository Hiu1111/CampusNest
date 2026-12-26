import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Street } from "../components/Buildings";
import { CampusPicker } from "../components/CampusPicker";
import { ChoiceGroup } from "../components/ChoiceGroup";
import { DescribeSearch } from "../components/DescribeSearch";
import { RecentSearches } from "../components/RecentSearches";
import { Chevron } from "../components/ui";
import { fetchCampuses } from "../lib/api";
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
import type { Campus, DescribedPreferences } from "../types/api";

const usesMore = (f: FormValues) =>
  Boolean(f.moveIn || f.bedrooms) || f.basis !== DEFAULT_FORM.basis || f.priority !== DEFAULT_FORM.priority;

type Errors = Partial<Record<"campus" | "budget" | "moveIn", string>>;

export function SearchPage({ aiEnabled }: { aiEnabled: boolean | null }) {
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

  return (
    <div className="page sm:!pt-10">
      <div className="grid items-end gap-x-8 sm:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:grid-cols-[minmax(0,1fr)_minmax(0,29rem)]">
        <div className="pb-5 sm:pb-9">
          <h1 className="text-[2rem] leading-[1.08] font-bold tracking-[-0.025em] sm:text-[2.5rem] lg:text-[2.875rem]">
            Find a home near campus
          </h1>
          <p className="mt-3 max-w-[34rem] text-lg leading-snug text-muted">
            Say what you can pay and how far you’ll travel. We compare the monthly cost and the trip,
            and point out what a listing leaves out.
          </p>
        </div>
        <Street className="h-24 w-full sm:h-auto" />
      </div>

      <form noValidate onSubmit={submit} className="rounded-b-panel border border-t-2 border-line border-t-ink bg-card">
        <div className="grid gap-x-5 gap-y-5 p-4 sm:p-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,3fr)_minmax(0,4fr)]">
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
          <div>
            <label htmlFor="budget" className="mb-1.5 block text-sm font-semibold">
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
            <p id="budget-hint" className="note mt-1.5">
              Has to cover {COVERS[form.basis]}.
            </p>
            {errors.budget && <Problem id="budget-error">{errors.budget}</Problem>}
          </div>
          <div>
            <div className="mb-1.5 flex justify-between text-sm">
              <label htmlFor="commute" className="font-semibold">
                Longest one-way commute
              </label>
              <output htmlFor="commute" className="font-semibold">
                {form.commute} min
              </output>
            </div>
            <input
              id="commute"
              type="range"
              className="block h-11 w-full accent-forest"
              min={COMMUTE_MIN}
              max={COMMUTE_MAX}
              step={COMMUTE_STEP}
              value={form.commute}
              aria-valuetext={`${form.commute} minutes`}
              onChange={(e) => update({ commute: Number(e.target.value) })}
            />
          </div>
        </div>

        <div className="grid gap-x-5 gap-y-5 px-4 pb-5 sm:px-6 sm:pb-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3.4fr)]">
          <ChoiceGroup
            legend="How you’ll get to campus"
            name="mode"
            options={TRAVEL_MODES}
            value={form.mode}
            onChange={(mode) => update({ mode })}
          />
          <ChoiceGroup
            legend="Housing type"
            name="type"
            options={HOUSING_TYPES}
            value={form.type}
            onChange={(type) => update({ type })}
          />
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

        <div className="flex flex-col gap-x-6 gap-y-2 border-t border-line p-4 sm:flex-row-reverse sm:items-center sm:justify-between sm:px-6">
          <button type="submit" className="btn-primary min-h-12 text-[1.0625rem] sm:px-10">
            Search homes
          </button>
          <button
            type="button"
            aria-expanded={more}
            aria-controls="more-options"
            className="link justify-center no-underline hover:underline"
            onClick={() => setMore(!more)}
          >
            {more ? "Fewer options" : "Move-in date, bedrooms and more"}
            <Chevron open={more} />
          </button>
        </div>
      </form>

      <DescribeSearch aiEnabled={aiEnabled} onRead={fillIn} onCampus={setCampus} />
      <RecentSearches />

      <section aria-labelledby="every-home" className="mt-14 border-t border-line pt-8">
        <h2 id="every-home" className="heading">
          What you’ll see for every home
        </h2>
        <dl className="mt-5 grid gap-x-10 gap-y-6 sm:grid-cols-3">
          {EVERY_HOME.map(([term, text]) => (
            <div key={term}>
              <dt className="font-semibold">{term}</dt>
              <dd className="mt-1 text-muted">{text}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

const COVERS: Record<FormValues["basis"], string> = {
  rent_only: "rent only",
  rent_and_fees: "rent and required fees",
  with_utilities: "rent, required fees and utilities",
};

const EVERY_HOME = [
  ["The monthly cost", "Rent, required fees and utilities, added up. If the listing doesn’t state one, we say so."],
  ["The trip to campus", "Minutes one way, walking, by transit or driving, with where the estimate came from."],
  ["Why it ranks where it does", "A score from two things: how much of your budget and how much of your time are left over."],
] as const;

const Problem = ({ id, children }: { id: string; children: string }) => (
  <p id={id} className="mt-1 text-sm font-semibold text-danger">
    {children}
  </p>
);
