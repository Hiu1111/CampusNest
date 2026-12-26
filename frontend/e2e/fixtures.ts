import { test as base, type Page } from "@playwright/test";

// OpenStreetMap's tile servers are for people, not test runs, so tests never call them.
export const test = base.extend({
  context: async ({ context }, use) => {
    await context.route("https://tile.openstreetmap.org/**", (route) => route.abort());
    await use(context);
  },
});
/** On phones the filters fold into one line. */
export async function openFilters(page: Page, isMobile: boolean) {
  if (isMobile) await page.getByRole("button", { name: /Filters$/ }).click();
}
export { expect } from "@playwright/test";
