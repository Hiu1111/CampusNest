import { expect, test } from "./fixtures";

const SAMPLE = "../backend/tests/data/test_listings.csv";
const RESULTS = "/results?campus=nyu-tandon&budget=5000&commute=30&mode=transit&type=any";

test("import a file, then find its listings in search", async ({ page }) => {
  await page.goto(RESULTS);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("No listings for");
  await page.getByRole("main").getByRole("link", { name: "Import listings" }).click();

  await page.getByLabel("Source name").fill("Browser Test");
  await page.getByRole("checkbox").check();

  // A bad file explains itself and stores nothing.
  await page.getByLabel("Listings file").setInputFiles({
    name: "bad.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("title,rent_usd\nTEST ONLY,lots\n"),
  });
  await page.getByRole("button", { name: "Import listings" }).click();
  await expect(page.getByRole("alert")).toContainText("Row 2, rent_usd: must be a dollar amount");

  await page.getByLabel("Listings file").setInputFiles(SAMPLE);
  await page.getByRole("button", { name: "Import listings" }).click();
  await expect(page.getByText("5 listings saved from Browser Test")).toBeVisible();
  await expect(page.getByText("1 duplicate skipped.")).toBeVisible();

  await page.goto(RESULTS);
  await expect(page.getByRole("article")).toHaveCount(4);
  await expect(page.getByText("Imported from Browser Test")).toHaveCount(4);
  await expect(page.getByText("fictional")).toHaveCount(0);
  await expect(page.getByText("1 no longer available")).toBeVisible();

  const weekly = page.getByRole("article", { name: "TEST ONLY weekly room" });
  await expect(weekly).toContainText("$1,300 / month");
  await expect(weekly).toContainText("Averaged from $300 per week");
  await expect(weekly.getByRole("link")).toHaveAttribute("href", "https://example.com/t-1");
  await weekly.getByRole("button", { name: /^Details/ }).click();
  const details = page.getByRole("dialog", { name: "TEST ONLY weekly room" });
  await expect(details).toContainText("when checked on Dec 24, 2026");
  await details.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("article", { name: "TEST ONLY old check" })).toContainText(
    "This may be out of date.",
  );
  await expect(weekly).toContainText("Travel times aren’t turned on for this site");
  await expect(page.getByText("/100")).toHaveCount(0); // nothing is scored without a commute
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  await page.screenshot({ path: "test-results/imported.png", fullPage: true });
});
