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
    const details = page.getByRole("dialog", { name: "Room in a 2-bedroom, utilities included" });
    await expect(details).toContainText("Included in rent");
    await details.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "List", exact: true }).click();
  } else {
    await expect(
      page.getByRole("article", { name: "Room in a 2-bedroom, utilities included" }),
    ).toBeInViewport();
  }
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

test("describe a search, refine it from the results, then compare", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Describe it instead" }).click();
  const say = async (words: string) => {
    await page.getByRole("textbox", { name: /Describe what you want|in your own words/ }).fill(words);
    await page.getByRole("button", { name: "Send" }).click();
  };
  await say("I’m going to NYU, have a $1,500 monthly budget and two roommates, within 30 minutes by subway");
  await page
    .getByRole("group", { name: "Which campus?" })
    .getByRole("button", { name: /Tandon/ })
    .click();
  await expect(page.getByRole("list", { name: "Your search so far" })).toContainText("2 roommates, a bedroom each");
  await expect(page.getByLabel(/^Monthly budget/)).toHaveValue("1500");
  await expect(page.getByLabel("Roommates")).toHaveValue("2");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/campus=nyu-tandon&budget=1500&commute=30&mode=transit.*roommates=2/);

  const log = page.getByRole("log", { name: "Conversation" });
  await expect(log).toContainText(/Cheapest: .* a month/);
  await expect(page.getByRole("article").filter({ hasText: "split 3 ways" }).first()).toBeVisible();
  await say("Increase my commute limit to 45 minutes and only show Brooklyn");
  await expect(page).toHaveURL(/commute=45.*area=Brooklyn/);
  await say("Compare the three best options");
  const dialog = page.getByRole("dialog", { name: "Compare homes" });
  await expect(dialog.getByRole("columnheader")).toHaveCount(4);
  await expect(dialog).toContainText("Your share, split 3 ways");
  await page.keyboard.press("Escape");

  await page.getByText("How this search ran").click();
  for (const agent of ["Campus", "Housing", "Transportation", "Budget", "Recommendation"])
    await expect(page.getByRole("listitem").filter({ hasText: `${agent} Agent` })).toContainText("Done");
  await expect(page.getByText("No AI wrote any of these results.")).toBeVisible();
});

test("any U.S. campus can be found, with other places to look when there are no homes", async ({ page }) => {
  await page.goto("/");
  const box = page.getByRole("combobox", { name: "Campus" });
  await box.fill("university of georgia");
  await page.getByRole("option", { name: /^University of Georgia .*Athens, GA/ }).click();
  await page.getByRole("button", { name: "Search homes" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/No listings for University of Georgia/);
  const more = page.getByRole("region", { name: "Find more listings" });
  await expect(more.getByRole("link", { name: /^Search Roomies/ })).toHaveAttribute("href", /rooms\/athens-ga\/search\?maximum-rent=1800/);
  await expect(more).toContainText("CampusNest hasn’t checked anything they show");
});

test("compare saved homes", async ({ page }) => {
  await page.goto("/results?campus=nyu-tandon&budget=1500&commute=45&mode=transit&type=any&roommates=2");
  for (const n of [0, 1]) await page.getByRole("button", { name: /^Save / }).nth(n).click();
  await page.getByRole("link", { name: "Saved" }).click();
  for (const n of [0, 1]) await page.getByRole("checkbox", { name: /^Compare/ }).nth(n).check();
  await page.getByRole("button", { name: "Compare 2 homes" }).click();
  await expect(page.getByRole("dialog").getByRole("columnheader")).toHaveCount(3);
});
