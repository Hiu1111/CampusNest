import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { loadEnv, type Plugin } from "vite";
import { defineConfig } from "vitest/config";

/** Limits what a built page may load, so injected content can't run or send data away. */
function contentPolicy(apiUrl: string): Plugin {
  const policy = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'", // the map positions its parts with inline styles
    "font-src 'self'",
    "img-src 'self' data: https:", // map tiles and photos from imported listings
    `connect-src 'self' ${new URL(apiUrl).origin}`,
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; ");
  return {
    name: "content-policy",
    apply: "build",
    transformIndexHtml: () => [
      {
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content: policy },
        injectTo: "head-prepend",
      },
    ],
  };
}

export default defineConfig(({ mode }) => ({
  // One .env at the repo root serves both apps; Vite exposes only VITE_ names.
  envDir: "..",
  build: { assetsInlineLimit: 0 }, // the content policy blocks fonts embedded in the CSS
  plugins: [
    react(),
    tailwindcss(),
    contentPolicy(loadEnv(mode, "..").VITE_API_BASE_URL || "http://localhost:8000"),
  ],
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/setup.ts"],
    testTimeout: 15_000, // shared CI machines can be slow
  },
}));
