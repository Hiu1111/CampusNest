import { lazy, Suspense } from "react";
import { Link, NavLink, Route, Routes, useLocation } from "react-router";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ModeNotice } from "./components/ModeNotice";
import { useHealth } from "./hooks/useHealth";
import { savedHomes } from "./lib/saved";
import { useStore } from "./lib/storage";
import { ResultsPage } from "./pages/ResultsPage";
import { SearchPage } from "./pages/SearchPage";

const ImportPage = lazy(() => import("./pages/ImportPage").then((m) => ({ default: m.ImportPage })));
const SavedPage = lazy(() => import("./pages/SavedPage").then((m) => ({ default: m.SavedPage })));

// Set by the site's owner. Only a web or email address, so it can't run code.
const FEEDBACK_URL: string = import.meta.env.VITE_FEEDBACK_URL ?? "";
const feedback = /^(https:\/\/|mailto:)/.test(FEEDBACK_URL) ? FEEDBACK_URL : null;

export function App() {
  const health = useHealth();
  const mode = health?.listing_mode ?? null;
  const savedCount = useStore(savedHomes).length;
  const { pathname } = useLocation();
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-20 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2"
      >
        Skip to main content
      </a>
      <header className="border-b border-line bg-card">
        <div className="mx-auto flex max-w-6xl items-center px-4 py-3 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5 rounded font-display text-xl font-bold text-forest">
            <img src="/favicon.svg" alt="" className="size-8" />
            CampusNest
          </Link>
          <nav aria-label="Main" className="ml-auto flex items-center gap-5">
            {mode === "imported" && (
              <NavLink to="/import" className={NAV}>
                Import<span className="sr-only sm:not-sr-only sm:whitespace-pre"> listings</span>
              </NavLink>
            )}
            <NavLink to="/saved" className={NAV}>
              Saved{savedCount > 0 && ` (${savedCount})`}
            </NavLink>
          </nav>
        </div>
      </header>
      <ModeNotice mode={mode} />
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 outline-none sm:px-6 sm:py-12">
        {/* A new page gets a fresh start after an error. */}
        <ErrorBoundary key={pathname}>
        <Suspense fallback={<p role="status">Loading…</p>}>
        <Routes>
          <Route path="/" element={<SearchPage aiEnabled={health?.ai_enabled ?? null} />} />
          <Route path="/results" element={<ResultsPage />} />
          <Route path="/import" element={<ImportPage mode={mode} />} />
          <Route path="/saved" element={<SavedPage mode={mode} />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
        </ErrorBoundary>
      </main>
      <footer className="border-t border-line px-4 py-5 text-center text-sm text-muted">
        Campus locations © OpenStreetMap contributors, available under the{" "}
        <a className="underline" href="https://www.openstreetmap.org/copyright">
          Open Database License
        </a>
        .
        {feedback && (
          <>
            {" "}
            <a className="underline" href={feedback} target="_blank" rel="noopener noreferrer">
              Send feedback<span className="sr-only"> (opens in a new tab)</span>
            </a>
          </>
        )}
      </footer>
    </div>
  );
}

const NAV =
  "inline-flex min-h-11 items-center rounded font-semibold text-forest underline aria-[current=page]:decoration-4";

function NotFound() {
  return (
    <>
      <h1 className="text-3xl font-bold">Page not found</h1>
      <Link to="/" className="btn-primary mt-6">
        Start a search
      </Link>
    </>
  );
}
