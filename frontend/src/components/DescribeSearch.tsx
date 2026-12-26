import { useEffect, useRef, useState } from "react";
import { ApiError, describeSearch } from "../lib/api";
import { calendarDate, campusLabel, money } from "../lib/format";
import { BASES, HOUSING_TYPES, PRIORITIES, TRAVEL_MODES } from "../lib/preferences";
import type { Campus, DescribedPreferences } from "../types/api";

interface Props {
  hidden: boolean;
  /** null until the server says. Nothing can be sent before the page can say where it goes. */
  aiEnabled: boolean | null;
  onRead: (settings: DescribedPreferences) => void;
  onCampus: (campus: Campus) => void;
}

/** Fills in the form from a sentence. The user always checks it and starts the search. */
export function DescribeSearch({ hidden, aiEnabled, onRead, onCampus }: Props) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [read, setRead] = useState<DescribedPreferences | null>(null);
  const request = useRef<AbortController>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function submit() {
    if (!text.trim() || busy || aiEnabled === null) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const settings = await describeSearch(text.trim(), controller.signal);
      if (controller.signal.aborted) return;
      setRead(settings);
      onRead(settings);
    } catch (problem) {
      if (controller.signal.aborted) return;
      setRead(null);
      setError(problem instanceof ApiError ? problem.message : "We couldn’t read that.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const filled = read ? describe(read) : [];
  return (
    <section id="describe-search" hidden={hidden} className="border-t border-line p-4 sm:px-6 sm:py-5">
      <label htmlFor="describe" className="block font-semibold">
        Describe what you want
      </label>
      <p id="describe-hint" className="note mt-0.5">
        We’ll fill in the form above for you to check.{" "}
        {aiEnabled === null
          ? "Checking how it will be read…"
          : aiEnabled
          ? "Your words are sent to Anthropic’s AI to read them, so leave out personal details."
          : "It understands simple phrases and doesn’t use AI."}
      </p>
      <div className="mt-2.5 flex flex-col gap-2.5 sm:flex-row">
      <textarea
        id="describe"
        aria-describedby="describe-hint"
        className="field resize-none sm:h-11 sm:min-h-11 sm:py-2.5 sm:leading-6"
        rows={2}
        maxLength={500}
        placeholder="Studio near NYU Tandon under $1,800, up to 30 minutes by subway"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="button" className="btn-secondary shrink-0 self-start" disabled={busy || aiEnabled === null} onClick={submit}>
        {busy ? "Reading…" : "Fill in the form"}
      </button>
      </div>
      <div role="status" className="mt-3 empty:hidden">
        {read && (
          <>
            <p>
              {filled.length > 0 ? (
                <>
                  <strong>Filled in:</strong> {filled.join(", ")}. Check it before you search.
                </>
              ) : (
                "We couldn’t tell any settings from that. Use the form above."
              )}
            </p>
            {read.unclear.length > 0 && (
              <ul className="mt-2 list-disc pl-5 text-sm">
                {read.unclear.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
      {read && read.campuses.length > 1 && (
        <div role="group" aria-label="Which campus?" className="mt-3">
          <p className="font-semibold">Which campus?</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {read.campuses.map((campus) => (
              <button
                key={campus.id}
                type="button"
                className="btn-secondary text-left"
                onClick={() => {
                  setRead({ ...read, campuses: [campus] });
                  onCampus(campus);
                }}
              >
                {campusLabel(campus)}
              </button>
            ))}
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 font-semibold text-danger">
          {error}
        </p>
      )}
    </section>
  );
}

const label = <T extends string>(options: { value: T; label: string }[], value: T | null) =>
  options.find((o) => o.value === value)?.label.toLowerCase();

function describe(read: DescribedPreferences): string[] {
  const [campus] = read.campuses;
  return [
    read.campuses.length === 1 && campus && campusLabel(campus),
    read.max_monthly_budget_cents !== null && `${money(read.max_monthly_budget_cents)} a month`,
    read.budget_basis && `budget covers ${label(BASES, read.budget_basis)}`,
    read.max_commute_minutes !== null && `up to ${read.max_commute_minutes} min`,
    label(TRAVEL_MODES, read.travel_mode),
    label(HOUSING_TYPES, read.housing_type),
    read.min_bedrooms !== null && `${read.min_bedrooms} or more bedrooms`,
    read.move_in_date && `move in by ${calendarDate(read.move_in_date)}`,
    read.priority && `priority: ${label(PRIORITIES, read.priority)}`,
  ].filter((part): part is string => Boolean(part));
}
