import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

const chrome = { ...devices["Desktop Chrome"], channel: "chrome" };
const phone = { ...devices["Pixel 7"], channel: "chrome" };
// Overrides .env, so tests can never reach an outside service.
const OFFLINE = {
  RENTCAST_API_KEY: "",
  ROUTING_PROVIDER: "none",
  ROUTING_CONTACT: "",
  LLM_PROVIDER: "none",
  ANTHROPIC_API_KEY: "",
  RATE_LIMIT_PER_MINUTE: "10000", // the tests search faster than a person would
};
const IMPORTED_API = "http://localhost:8001";
const IMPORTED_WEB = "http://localhost:5174";
// Imported mode gets its own ports and a throwaway database, never the real one.
const scratch = mkdtempSync(join(tmpdir(), "campusnest-e2e-"));
const database = join(scratch, "test.db");

/**
 * Tests the production build, so its content policy and split files are tested too. The two
 * previews have their own folders and ports, so Vite's one-per-project lock isn't needed.
 */
const site = (name: string, port: number, api: string) => {
  const folder = join(scratch, name);
  return {
    command: `npx vite build --outDir "${folder}" --emptyOutDir && npx vite preview --outDir "${folder}" --port ${port} --strictPort --bypass-lock`,
    url: `http://localhost:${port}`,
    env: { VITE_API_BASE_URL: api, VITE_MAP_TILE_URL: "", VITE_FEEDBACK_URL: "" },
    reuseExistingServer: false,
  };
};

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  // Two installed Chromes starting together sometimes hung before opening a page.
  workers: 1,
  timeout: 15_000,
  use: { baseURL: "http://localhost:5173", screenshot: "only-on-failure" },
  // Uses the installed Google Chrome, so no separate browser download is needed.
  projects: [
    { name: "desktop", testMatch: ["search.spec.ts", "launch.spec.ts"], use: chrome },
    { name: "mobile", testMatch: ["search.spec.ts", "launch.spec.ts"], use: phone },
    {
      name: "imported",
      testMatch: "imported.spec.ts",
      use: { ...phone, baseURL: IMPORTED_WEB },
    },
  ],
  webServer: [
    {
      command: ".venv/bin/uvicorn app.main:app --port 8000",
      cwd: "../backend",
      url: "http://localhost:8000/health",
      env: { LISTING_MODE: "demo", ...OFFLINE },
      // Never reuse a running server: it could be using live listings with a request limit.
      reuseExistingServer: false,
    },
    site("demo", 5173, "http://localhost:8000"),
    {
      command: ".venv/bin/uvicorn app.main:app --port 8001",
      cwd: "../backend",
      url: `${IMPORTED_API}/health`,
      env: {
        LISTING_MODE: "imported",
        ...OFFLINE,
        DATABASE_URL: `sqlite:///${database}`,
        FRONTEND_ORIGIN: IMPORTED_WEB,
      },
    },
    site("imported", 5174, IMPORTED_API),
  ],
});
