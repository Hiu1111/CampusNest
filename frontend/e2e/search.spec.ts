import { expect, openFilters, test } from "./fixtures";

test("search, compare filters, edit and go back", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Demo — fictional data.")).toBeVisible();

  // Ambiguous campus: nothing is chosen until the user picks.
  const campuses = page.getByRole("listbox", { name: "Matching campuses" }).getByRole("option");
  await page.getByRole("combobox", { name: "Campus" }).fill("NYU");
  await expect(campuses).toHaveCount(2);
  await page.getByRole("button", { name: "Search homes" }).click();
  await expect(page.getByText("Choose a campus from the list.")).toBeVisible();
  await campuses.filter({ hasText: "Tandon" }).click();
  await page.getByRole("button", { name: "Search homes" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toContainText("Tandon");
  await expect(page.getByRole("article")).toHaveCount(4);
  await expect(page.getByRole("article").getByText("Demo — fictional data")).toHaveCount(4);

  await page.getByLabel("Sort by").selectOption("commute");
  await expect(page.getByRole("article").first()).toContainText("9 min");

  // Edit keeps the campus; new settings change the results.
  await page.getByRole("link", { name: "Edit search" }).click();
  await expect(page.getByRole("group", { name: "Campus", exact: true })).toContainText("Tandon");
  await page.getByLabel("Housing type").selectOption("studio");
  await page.getByRole("button", { name: "Search homes" }).click();
  await expect(page.getByText("No demo homes fit this search")).toBeVisible();

  await page.goBack();
  await expect(page.getByLabel("Housing type")).toHaveValue("studio");
  await page.getByLabel("Monthly budget").fill("3000");
  await page.getByRole("button", { name: "Search homes" }).click();
  await expect(page.getByRole("article")).toHaveCount(2);
});

test("campus without listings shows no coverage", async ({ page }) => {
  await page.goto("/results?campus=uconn-stamford&budget=1800&commute=30&mode=transit&type=any");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("No listings for");
});

test("browse to a campus from its photo", async ({ page }) => {
  await page.goto("/saved");
  await page.getByRole("link", { name: "Campuses" }).click();
  const photo = page.getByRole("link", { name: /NYU Washington Square/ });
  await expect(photo).toBeInViewport();
  await photo.click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Homes near New York University, Washington Square");
  await expect(page.getByRole("article").first()).toBeVisible();
});

test("pages do not scroll sideways", async ({ page }) => {
  for (const url of ["/", "/credits", "/results?campus=nyu-tandon&budget=5000&commute=60&mode=transit&type=any"]) {
    await page.goto(url);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  }
});

test("filter, map and compare stay in step", async ({ page, isMobile }) => {
  await page.goto("/results?campus=nyu-tandon&budget=1800&commute=30&mode=transit&type=any");
  await expect(page.getByRole("article")).toHaveCount(4);
  await expect(page.getByRole("article").first()).toContainText("Best match");
  await expect(page.getByRole("article").first()).toContainText("41/100");

  // Widening a filter on the results page searches again.
  await openFilters(page, isMobile);
  await page.getByLabel("Budget per month").fill("3000");
  await expect(page.getByRole("article")).toHaveCount(6);
  await expect(page).toHaveURL(/budget=3000/);
  await page.getByLabel("Housing type").selectOption("studio");
  await expect(page.getByRole("article")).toHaveCount(2);
  await page.getByLabel("Housing type").selectOption("any");
  await expect(page.getByRole("article")).toHaveCount(6);

  // Marker to card.
  if (isMobile) await page.getByRole("button", { name: "Map", exact: true }).click();
  await page.getByRole("button", { name: /^Room in a 2-bedroom, utilities included, \$1,790 a month/ }).click();
  if (isMobile) {
    const summary = page.getByRole("region", { name: "Selected home" });
    await expect(summary).toBeInViewport({ ratio: 1 });
    await expect(summary).toContainText("Room in a 2-bedroom, utilities included");
    await summary.getByRole("button", { name: "Details" }).click();
  }
  await expect(
    page.getByRole("article", { name: "Room in a 2-bedroom, utilities included" }),
  ).toBeInViewport();
  await expect(
    page.getByRole("button", { name: "Show on map Room in a 2-bedroom, utilities included" }),
  ).toHaveAttribute("aria-pressed", "true");

  // Card to marker.
  await page.getByRole("button", { name: "Show on map Share of a 3-bedroom apartment" }).click();
  const marker = page.getByRole("button", { name: /^Share of a 3-bedroom apartment/ });
  await expect(marker).toHaveAttribute("aria-pressed", "true");
  await expect(marker).toBeInViewport();
  if (isMobile) await page.getByRole("button", { name: "List", exact: true }).click();

  for (const name of ["Garden-level studio", "Share of a 3-bedroom apartment", "Furnished room in an elevator building"])
    await page.getByRole("checkbox", { name: `Compare ${name}` }).check();
  await expect(page.getByRole("checkbox", { name: /^Compare Private room/ })).toBeDisabled();
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Compare homes" });
  await expect(dialog.getByRole("columnheader")).toHaveCount(4);
  await expect(dialog).toContainText("Plus unknown utilities");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("describe a search, check the form, then see how it ran", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Describe it instead" }).click();
  await page
    .getByLabel("Describe what you want")
    .fill("Room near NYU under $1,900, up to 25 minutes by subway, have to move in 2027-02-01");
  await page.getByRole("button", { name: "Fill in the form" }).click();
  await expect(page.getByText("$1,900 a month, up to 25 min")).toBeVisible();
  await page
    .getByRole("group", { name: "Which campus?" })
    .getByRole("button", { name: /Tandon/ })
    .click();
  await expect(page.getByLabel("Monthly budget")).toHaveValue("1900");
  await page.getByRole("button", { name: "Search homes" }).click();
  await expect(page.getByRole("article").first()).toBeVisible();
  await expect(page).toHaveURL(/campus=nyu-tandon&budget=1900&commute=25&mode=transit.*moveIn=2027-02-01/);

  await page.getByText("How this search ran").click();
  for (const agent of ["Campus", "Housing", "Transportation", "Budget", "Recommendation"])
    await expect(page.getByRole("listitem").filter({ hasText: `${agent} Agent` })).toContainText("Done");
  await expect(page.getByText("No AI wrote any of these results.")).toBeVisible();
});
