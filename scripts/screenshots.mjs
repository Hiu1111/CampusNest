// Retakes the README screenshots from demo mode, so no real listing is ever in one.
// With the backend (LISTING_MODE=demo) and the frontend running: node scripts/screenshots.mjs
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(new URL("../frontend/package.json", import.meta.url))("@playwright/test");
const folder = fileURLToPath(new URL("../docs/screenshots/", import.meta.url));
const site = "http://localhost:5173";
const results = `${site}/results?campus=nyu-tandon&budget=3000&commute=30&mode=transit&type=any`;

const health = await (await fetch("http://localhost:8000/health")).json();
if (health.listing_mode !== "demo") throw new Error("The backend isn't in demo mode. Nothing was saved.");

const browser = await chromium.launch({ channel: "chrome" });
const shot = (page, name) => page.screenshot({ path: `${folder}${name}.png` });
const wide = await browser.newPage({ viewport: { width: 1440, height: 900 } });

await wide.goto(results);
await wide.locator(".price-pin").first().waitFor();
await wide.waitForLoadState("networkidle"); // the map background
await shot(wide, "results");
for (const box of [0, 1, 2]) await wide.getByRole("checkbox", { name: /^Compare/ }).nth(box).check();
await wide.getByRole("button", { name: "Compare", exact: true }).click();
await wide.getByRole("dialog").waitFor();
await shot(wide, "compare");
await wide.keyboard.press("Escape");
for (const n of [0, 1]) await wide.getByRole("button", { name: /^Save / }).nth(n).click();
await wide.getByText("How this search ran").click();
await wide.getByText("How this search ran").evaluate((e) => e.scrollIntoView({ block: "start" }));
await wide.waitForTimeout(6500); // the "Saved" message goes away
await shot(wide, "agents");
await wide.goto(`${site}/saved`);
await wide.getByText("Still in the demo data.").first().waitFor();
await shot(wide, "saved");
await wide.goto(site);
await wide.getByText("Recent searches").waitFor();
await wide.getByLabel("Describe what you want").waitFor();
await wide.waitForTimeout(1500); // the window lights up
await shot(wide, "search");

const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await phone.goto(results);
await phone.getByRole("article").first().waitFor();
await phone.getByRole("article").first().evaluate((e) => e.scrollIntoView());
await shot(phone, "phone");
await phone.getByRole("button", { name: "Map", exact: true }).click();
await phone.locator(".price-pin").first().waitFor();
await phone.waitForLoadState("networkidle");
await phone.locator(".price-pin").first().click();
await phone.waitForTimeout(500);
await shot(phone, "phone-map");
await phone.goto(site);
await phone.getByText("Recent searches").waitFor();
await phone.waitForTimeout(1500);
await shot(phone, "phone-search");
await browser.close();
