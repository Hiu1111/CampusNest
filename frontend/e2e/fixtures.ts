import { test as base } from "@playwright/test";

// OpenStreetMap's tile servers are for people, not test runs, so tests never call them.
export const test = base.extend({
  context: async ({ context }, use) => {
    await context.route("https://tile.openstreetmap.org/**", (route) => route.abort());
    await use(context);
  },
});
export { expect } from "@playwright/test";
