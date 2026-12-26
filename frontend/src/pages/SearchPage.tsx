import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { CampusPicker } from "../components/CampusPicker";
import { ChoiceGroup } from "../components/ChoiceGroup";
import { DescribeSearch } from "../components/DescribeSearch";
import { RecentSearches } from "../components/RecentSearches";
import { fetchCampuses } from "../lib/api";
import { todayIso } from "../lib/format";
import {
  BASES,
  BUDGET_MAX,
  BUDGET_MIN,
  COMMUTE_MAX,
  COMMUTE_MIN,
  COMMUTE_STEP,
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

type Errors = Partial<Record<"campus" | "budget" | "moveIn", string>>;

export function SearchPage({ aiEnabled }: { aiEnabled: boolean | null }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const campusId = params.get("campus");
  const [form, setForm] = useState(() => toFormValues(params));
  const [campus, setCampus] = useState<Campus | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const campusRef = useRef<HTMLInputElement>(null);
  const budgetRef = useRef<HTMLInputElement>(null);
  const moveInRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = "Find student housing | CampusNest";
  }, []);

  // Restore the campus when the user comes back to edit a search.
  useEffect(() => {
    if (!campusId) return;
    const controller = new AbortController();
    fetchCampuses("", controller.signal).then(
      ({ candidates }) => {
        if (controller.signal.aborted) return;
        const previous = candidates.find((c) => c.id === campusId);
        if (previous) setCampus((current) => current ?? previous);
      },
      () => {}, // The picker stays empty and the user can choose again.
    );
    return () => controller.abort();
  }, [campusId]);

  function update(change: Partial<FormValues>) {
    setForm((current) => ({ ...current, ...change }));
  }

  /** Changes only what the description stated. Everything else stays as it was. */
  function fillIn(read: DescribedPreferences) {
    const [only] = read.campuses;
    if (read.campuses.length > 0) setCampus(read.campuses.length === 1 ? only! : null);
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
    setErrors({});
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const found: Errors = {};
    if (!campus) found.campus = "Choose a campus from the list.";
    if (parseBudget(form.budget) === null)
      found.budget = `Enter a whole dollar amount from $${BUDGET_MIN} to $${BUDGET_MAX.toLocaleString("en-US")}.`;
    if (moveInRef.current?.validity.badInput) found.moveIn = "Enter a complete date, or clear it.";
    else if (form.moveIn && form.moveIn < todayIso()) found.moveIn = "Choose today or a later date.";
    setErrors(found);

    if (found.campus) campusRef.current?.focus();
    else if (found.budget) budgetRef.current?.focus();
    else if (found.moveIn) moveInRef.current?.focus();
    else if (campus) {
      const next = toSearchParams(campus.id, form);
      // Save the choices on this history entry so the Back button restores them.
      navigate(`/?${next}`, { replace: true });
      navigate(`/results?${next}`);
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Find a home near your campus</h1>
      <p className="mt-3 max-w-xl text-lg text-muted">
        Set your budget and the longest trip you’d accept. We’ll show what fits, and what each
        listing leaves out.
      </p>

      <RecentSearches />

      <DescribeSearch aiEnabled={aiEnabled} onRead={fillIn} onCampus={setCampus} />

      <form
        noValidate
        onSubmit={submit}
        className="mt-8 grid gap-7 rounded-2xl border border-line bg-card p-5 sm:p-8"
      >
        <CampusPicker
          selected={campus}
          onSelect={(next) => {
            setCampus(next);
            setErrors((e) => ({ ...e, campus: undefined }));
            if (!next) requestAnimationFrame(() => campusRef.current?.focus());
          }}
          error={errors.campus}
          inputRef={campusRef}
        />

        <div className="grid gap-7 sm:grid-cols-2">
          <div>
            <label htmlFor="budget" className="mb-1.5 block font-semibold">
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
            <p id="budget-hint" className="mt-1.5 text-sm text-muted">
              US dollars. Choose below what it has to cover.
            </p>
            {errors.budget && (
              <p id="budget-error" className="mt-1 text-sm font-semibold text-danger">
                {errors.budget}
              </p>
            )}
          </div>

          <div>
            <div className="mb-1.5 flex justify-between">
              <label htmlFor="commute" className="font-semibold">
                Longest one-way commute
              </label>
              <output htmlFor="commute" className="font-semibold tabular-nums text-forest">
                {form.commute} min
              </output>
            </div>
            <input
              id="commute"
              type="range"
              className="h-11 w-full accent-forest"
              min={COMMUTE_MIN}
              max={COMMUTE_MAX}
              step={COMMUTE_STEP}
              value={form.commute}
              aria-valuetext={`${form.commute} minutes`}
              onChange={(e) => update({ commute: Number(e.target.value) })}
            />
          </div>
        </div>

        <ChoiceGroup
          legend="Your budget covers"
          name="basis"
          options={BASES}
          value={form.basis}
          onChange={(basis) => update({ basis })}
        />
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

        <ChoiceGroup
          legend="What matters more"
          name="priority"
          options={PRIORITIES}
          value={form.priority}
          onChange={(priority) => update({ priority })}
        />

        <div className="grid gap-7 sm:grid-cols-2">
          <div>
            <label htmlFor="move-in" className="mb-1.5 block font-semibold">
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
            {errors.moveIn && (
              <p id="move-in-error" className="mt-1 text-sm font-semibold text-danger">
                {errors.moveIn}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="bedrooms" className="mb-1.5 block font-semibold">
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
            <p id="bedrooms-hint" className="mt-1.5 text-sm text-muted">
              Counts bedrooms the rent covers. Studios count as none.
            </p>
          </div>
        </div>

        <button type="submit" className="btn-primary min-h-12 text-lg sm:justify-self-start sm:px-8">
          Search homes
        </button>
      </form>
    </div>
  );
}
