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
const CreditsPage = lazy(() => import("./pages/CreditsPage").then((m) => ({ default: m.CreditsPage })));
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
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-40 focus:rounded-control focus:bg-card focus:px-4 focus:py-2"
      >
        Skip to main content
      </a>
      <ModeNotice mode={mode} />
      <header className="border-b border-line bg-card">
        <div className={`flex items-center px-4 py-2 sm:px-6 sm:py-3.5 ${pathname === "/results" ? "" : "mx-auto max-w-7xl"}`}>
          <Link to="/" className="flex min-h-11 items-center gap-2.5 rounded-control font-display text-2xl max-[22rem]:text-xl sm:text-[1.625rem] leading-none font-medium tracking-[-0.025em]">
            <img src="/favicon.svg" alt="" width="30" height="30" className="size-[1.875rem] max-[23rem]:hidden" />
            CampusNest
          </Link>
          <nav aria-label="Main" className="ml-auto flex items-center gap-4 whitespace-nowrap max-[22rem]:gap-3 max-[22rem]:text-sm sm:gap-8">
            <Link to="/#campuses" className={NAV}>
              Campuses
            </Link>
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
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        {/* A new page gets a fresh start after an error. */}
        <ErrorBoundary key={pathname}>
        <Suspense fallback={<p role="status" className="page">Loading…</p>}>
        <Routes>
          <Route path="/" element={<SearchPage mode={mode} aiEnabled={health?.ai_enabled ?? null} />} />
          <Route path="/results" element={<ResultsPage aiEnabled={health?.ai_enabled ?? null} />} />
          <Route path="/import" element={<ImportPage mode={mode} />} />
          <Route path="/saved" element={<SavedPage mode={mode} />} />
          <Route path="/credits" element={<CreditsPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
        </ErrorBoundary>
      </main>
      <footer className={`border-t border-line text-sm text-muted ${pathname === "/results" ? "pb-24" : "mt-20"}`}>
        <div className="mx-auto flex max-w-7xl flex-col gap-x-8 gap-y-2 px-4 py-6 sm:flex-row sm:flex-wrap sm:items-center sm:px-6">
          <p className="sm:mr-auto">Campus photos don’t show homes for rent. Not affiliated with these universities.</p>
          <Link className="underline" to="/credits">
            Photo credits
          </Link>
          <a className="underline" href="https://www.openstreetmap.org/copyright">
            Maps © OpenStreetMap contributors
          </a>
          {feedback && (
            <a className="underline" href={feedback} target="_blank" rel="noopener noreferrer">
              Send feedback<span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
        </div>
      </footer>
    </div>
  );
}

const NAV =
  "inline-flex min-h-11 items-center border-b-2 border-transparent font-semibold hover:border-ink aria-[current=page]:border-forest";

function NotFound() {
  return (
    <div className="page">
      <h1 className="title">Page not found</h1>
      <Link to="/" className="btn-primary mt-6">
        Start a search
      </Link>
    </div>
  );
}
