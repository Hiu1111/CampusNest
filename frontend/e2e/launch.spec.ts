import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, openFilters, test } from "./fixtures";

const RESULTS = "/results?campus=nyu-tandon&budget=1800&commute=30&mode=transit&type=any";

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
}

test("save a home, reload, reopen its search and remove it", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (m) => {
    // The tests block map tiles on purpose.
    if (m.type() === "error" && !m.location().url.includes("tile.openstreetmap")) problems.push(m.text());
  });
  page.on("pageerror", (e) => problems.push(e.message));

  await page.goto(RESULTS);
  const save = page.getByRole("button", { name: "Save Room in a 2-bedroom, utilities included" });
  await save.click();
  await expect(save).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Saved in this browser.")).toBeVisible();
  await page.reload();
  await expect(save).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("link", { name: "Saved (1)" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Saved homes");
  await expect(page.getByRole("article")).toContainText("Still in the demo data.");
  await expectAccessible(page);
  await page.getByRole("link", { name: /^Open its search/ }).click();
  await expect(page).toHaveURL(RESULTS);
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Saved homes");
  await page.getByRole("button", { name: "Remove Room in a 2-bedroom, utilities included" }).click();
  await expect(page.getByText("Nothing saved yet.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Nothing saved yet.")).toBeVisible();
  expect(problems).toEqual([]);
});

test("recent searches survive a reload and can be cleared", async ({ page, isMobile }) => {
  await page.goto(RESULTS);
  await expect(page.getByRole("article").first()).toBeVisible();
  await openFilters(page, isMobile);
  await page.getByLabel("Budget per month").fill("3000");
  await expect(page.getByRole("article")).toHaveCount(6);
  await page.goto("/");
  const recent = page.getByRole("region", { name: "Recent searches" });
  await expect(recent.getByRole("listitem")).toHaveCount(1); // the change replaced the first one
  await expect(recent).toContainText("$3,000 a month, 30 min by public transit");
  await recent.getByRole("link").click();
  await expect(page.getByRole("article")).toHaveCount(6);
  await page.goto("/");
  await recent.getByRole("button", { name: "Clear all" }).click();
  await expect(recent).toBeHidden();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(recent).toBeHidden();
});

test("the server being down or busy is explained, and retrying works", async ({ page }) => {
  await page.route("**/api/search/stream", (route) => route.abort());
  await page.goto(RESULTS);
  await expect(page.getByRole("alert")).toContainText("We couldn’t reach the CampusNest server.");
  await page.unroute("**/api/search/stream");
  await page.route("**/api/search/stream", (route) =>
    route.fulfill({
      status: 429,
      headers: { "Retry-After": "12", "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "Retry-After" },
      json: { detail: "x" },
    }),
  );
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("alert")).toContainText("Wait 12 seconds");
  await page.unroute("**/api/search/stream");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("article").first()).toBeVisible();
});

test("no known accessibility problems", async ({ page, isMobile }) => {
  await page.goto("/");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Describe it instead" }).click();
  await expect(page.getByLabel("Describe what you want")).toBeVisible();
  await page.getByRole("button", { name: "More filters" }).click();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Search homes" }).click();
  await page.getByRole("combobox", { name: "Campus" }).fill("NYU");
  await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(2);
  await expectAccessible(page);

  await page.goto(RESULTS);
  await expect(page.getByRole("article").first()).toBeVisible();
  await page.getByRole("button", { name: /^Details for/ }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await page.getByText("How this search ran").click();
  await openFilters(page, isMobile);
  await expectAccessible(page);
  await openFilters(page, isMobile); // closes them
  if (isMobile) await page.getByRole("button", { name: "Map", exact: true }).click();
  await expect(page.locator(".price-pin").first()).toBeVisible();
  await expectAccessible(page);
  if (isMobile) await page.getByRole("button", { name: "List", exact: true }).click();
  for (const box of [0, 1]) await page.getByRole("checkbox", { name: /^Compare/ }).nth(box).check();
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectAccessible(page);

  await page.goto("/results?campus=uconn-stamford&budget=1800&commute=30&mode=transit&type=any");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("No listings for");
  await expectAccessible(page);
  for (const url of ["/credits", "/nowhere"]) {
    await page.goto(url);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectAccessible(page);
  }
});

test("search with the keyboard only", async ({ page, isMobile }) => {
  test.skip(isMobile, "No keyboard");
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
  await page.getByRole("combobox", { name: "Campus" }).focus();
  await page.keyboard.type("tandon");
  await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("group", { name: "Campus", exact: true })).toContainText("Tandon");
  // The campus box is gone, so focus moves to the button that replaced it, one frame later.
  await expect(page.getByRole("button", { name: /^Change/ })).toBeFocused();
  await page.getByLabel("Monthly budget").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await expect(page.getByRole("article").first()).toBeVisible();
});
