import { useId, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { useCampusSearch } from "../hooks/useCampusSearch";
import type { Campus } from "../types/api";

interface Props {
  selected: Campus | null;
  /** A campus was chosen earlier and its name is still loading. */
  restoring: boolean;
  onSelect: (campus: Campus | null) => void;
  error?: string;
  inputRef: Ref<HTMLInputElement>;
}

/** Combobox that never picks a campus on the user's behalf, even for a single match. */
export function CampusPicker({ selected, restoring, onSelect, error, inputRef }: Props) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const changeRef = useRef<HTMLButtonElement>(null);
  const search = useCampusSearch(selected ? "" : query);
  const candidates = search.status === "ready" ? search.candidates : [];
  const showList = open && candidates.length > 0;

  function choose(campus: Campus) {
    onSelect(campus);
    setOpen(false);
    setActive(-1);
    // The input is replaced by the summary, so move focus somewhere sensible.
    requestAnimationFrame(() => changeRef.current?.focus());
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      setOpen(false);
      setActive(-1);
    } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && candidates.length) {
      event.preventDefault();
      setOpen(true);
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i < 0 && step < 0 ? candidates.length - 1 : (i + step + candidates.length) % candidates.length));
    } else if (event.key === "Enter" && showList) {
      // Enter picks a highlighted option; otherwise it must not submit the form.
      event.preventDefault();
      const campus = candidates[active];
      if (campus) choose(campus);
    }
  }

  if (selected || restoring) {
    return (
      <div role="group" aria-label="Campus">
        <p className="mb-1.5 text-sm font-semibold">Campus</p>
        <div className="flex items-center justify-between gap-3 rounded-control border border-forest bg-mist py-1 pl-3 pr-1.5">
          {selected ? (
            <CampusText campus={selected} />
          ) : (
            <span role="status" className="min-h-[2.625rem] content-center text-muted">
              Loading your campus…
            </span>
          )}
          <button
            ref={changeRef}
            type="button"
            className="link shrink-0 px-2"
            onClick={() => {
              setQuery("");
              onSelect(null);
            }}
          >
            Change<span className="sr-only"> campus</span>
          </button>
        </div>
      </div>
    );
  }

  let hint = "Type a school or city, then choose your campus.";
  if (search.status === "loading") hint = "Looking for campuses…";
  else if (search.status === "error") hint = `${search.message} Edit the name to try again.`;
  else if (search.status === "ready") {
    if (candidates.length === 0)
      hint = `No supported campus matches “${query.trim()}”. The pilot covers NYU, Northeastern and UConn.`;
    else if (candidates.length === 1) hint = "1 campus matches. Select it to confirm.";
    else hint = `${candidates.length} campuses match. Choose the one you’ll attend.`;
  }

  return (
    <div
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <label htmlFor={`${id}-input`} className="mb-1.5 block text-sm font-semibold">
        Campus
      </label>
      <input
        ref={inputRef}
        id={`${id}-input`}
        className="field"
        type="text"
        role="combobox"
        autoComplete="off"
        maxLength={100}
        placeholder="e.g. NYU Tandon"
        aria-expanded={showList}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? `${id}-${active}` : undefined}
        aria-invalid={Boolean(error)}
        aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(-1);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />
      <ul
        id={`${id}-list`}
        role="listbox"
        aria-label="Matching campuses"
        hidden={!showList}
        className="absolute inset-x-0 z-10 top-[4.75rem] max-h-80 overflow-auto rounded-panel border border-field bg-card shadow-float"
      >
        {candidates.map((campus, i) => (
          <li
            key={campus.id}
            id={`${id}-${i}`}
            role="option"
            aria-selected={i === active}
            className={`cursor-pointer border-b border-line px-3 py-2.5 last:border-0 ${i === active ? "bg-mist" : ""}`}
            onMouseEnter={() => setActive(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(campus)}
          >
            <CampusText campus={campus} />
          </li>
        ))}
      </ul>
      <p id={`${id}-hint`} role="status" className="mt-1.5 text-sm text-muted">
        {hint}
      </p>
      {error && (
        <p id={`${id}-error`} className="mt-1 text-sm font-semibold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function CampusText({ campus }: { campus: Campus }) {
  return (
    <span className="block">
      <span className="block font-semibold leading-snug">{campus.campus_name}</span>
      <span className="block text-sm leading-snug text-muted">
        {campus.university_name} · {campus.city}, {campus.state}
      </span>
    </span>
  );
}
