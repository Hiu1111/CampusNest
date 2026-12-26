interface Props<T extends string> {
  legend: string;
  name: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}

/** One joined row of choices. On narrow screens it wraps into equal cells. */
export function ChoiceGroup<T extends string>({ legend, name, options, value, onChange }: Props<T>) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-sm font-semibold">{legend}</legend>
      <div
        className={`grid gap-px overflow-clip rounded-control border border-field bg-line sm:flex ${options.length > 3 ? "grid-cols-2" : "grid-cols-3"}`}
      >
        {options.map((option) => (
          <label
            key={option.value}
            className={`flex min-h-11 flex-1 cursor-pointer items-center justify-center bg-card px-2 py-1.5 text-center text-[0.9375rem] leading-tight whitespace-normal hover:bg-mist has-checked:bg-forest has-checked:font-semibold has-checked:text-white has-focus-visible:z-10 has-focus-visible:outline-3 has-focus-visible:-outline-offset-4 has-focus-visible:outline-field has-checked:has-focus-visible:outline-white sm:px-3 sm:whitespace-nowrap ${options.length > 3 ? "first:col-span-2" : ""}`}
          >
            <input
              type="radio"
              className="sr-only"
              name={name}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
