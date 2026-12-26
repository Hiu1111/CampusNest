import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { ApiError, ImportError, importListings } from "../lib/api";
import { plural } from "../lib/format";
import type { ImportResult, ImportRowError, SourceKind } from "../types/api";

type State =
  | { status: "idle" | "sending" }
  | { status: "done"; result: ImportResult }
  | { status: "failed"; message: string; rows: ImportRowError[] };

export function ImportPage({ mode }: { mode: SourceKind | null }) {
  const [state, setState] = useState<State>({ status: "idle" });
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    document.title = "Import listings | CampusNest";
  }, []);

  if (mode !== "imported") {
    return (
      <div className="max-w-2xl">
        <h1 className="text-3xl font-bold sm:text-4xl">Importing is off</h1>
        <p className="mt-3 text-lg">
          {mode === "demo"
            ? "The server is showing demo data. Set LISTING_MODE=imported in the .env file and restart the backend to import listings."
            : mode === "rentcast"
              ? "The server is showing RentCast listings. Set LISTING_MODE=imported in the .env file and restart the backend to import listings."
              : "Waiting for the CampusNest server."}
        </p>
      </div>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setState({ status: "sending" });
    try {
      const result = await importListings(
        data.get("file") as File,
        String(data.get("source")),
        new AbortController().signal,
      );
      setState({ status: "done", result });
      formRef.current?.reset();
    } catch (error) {
      setState({
        status: "failed",
        message: error instanceof ApiError ? error.message : "The import failed.",
        rows: error instanceof ImportError ? error.rows : [],
      });
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Import listings</h1>
      <p className="mt-3 text-lg text-muted">
        Add real listings from a source you’re allowed to use. Every listing needs a link to the
        original and the date it was checked.
      </p>

      <form
        ref={formRef}
        onSubmit={submit}
        className="mt-8 grid gap-6 rounded-2xl border border-line bg-card p-5 sm:p-8"
      >
        <div>
          <label htmlFor="source" className="mb-1.5 block font-semibold">
            Source name
          </label>
          <input
            id="source"
            name="source"
            className="field"
            required
            maxLength={80}
            pattern=".*[A-Za-z0-9].*"
            title="Use at least one letter or number"
            aria-describedby="source-hint"
          />
          <p id="source-hint" className="mt-1.5 text-sm text-muted">
            Shown on every listing. Use the same name each time to update earlier imports.
          </p>
        </div>
        <div>
          <label htmlFor="file" className="mb-1.5 block font-semibold">
            Listings file
          </label>
          <input
            id="file"
            name="file"
            type="file"
            accept=".csv,.json"
            required
            className="field"
            aria-describedby="file-hint"
          />
          <p id="file-hint" className="mt-1.5 text-sm text-muted">
            CSV or JSON, up to 500 listings and 1 MB. The columns are listed in docs/providers.md.
          </p>
        </div>
        <label className="flex items-start gap-3">
          <input type="checkbox" required className="mt-1 size-5 shrink-0 accent-forest" />
          <span>I have permission from this source to store and show these listings.</span>
        </label>
        <button
          type="submit"
          className="btn-primary sm:justify-self-start"
          disabled={state.status === "sending"}
        >
          {state.status === "sending" ? "Importing…" : "Import listings"}
        </button>
      </form>

      <div role="status" className="mt-6">
        {state.status === "done" && (
          <div className="rounded-2xl bg-mist p-5">
            <h2 className="text-xl font-bold">
              {plural(state.result.stored, "listing", "listings")} saved from{" "}
              {state.result.source_name}
            </h2>
            {state.result.duplicates_skipped > 0 && (
              <p>{plural(state.result.duplicates_skipped, "duplicate", "duplicates")} skipped.</p>
            )}
            {state.result.outdated_skipped > 0 && (
              <p>
                {state.result.outdated_skipped} skipped because we already have a newer copy.
              </p>
            )}
            <Link to="/" className="mt-3 inline-block font-semibold text-forest underline">
              Search homes
            </Link>
          </div>
        )}
      </div>
      {state.status === "failed" && (
        <div role="alert" className="rounded-2xl border border-danger p-5">
          <h2 className="text-xl font-bold text-danger">The file wasn’t imported</h2>
          <p>{state.message}</p>
          {state.rows.length > 0 && (
            <ul className="mt-3 list-disc pl-5">
              {state.rows.map((e, i) => (
                <li key={i} className="wrap-anywhere">
                  Row {e.row}
                  {e.field && `, ${e.field}`}: {e.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
