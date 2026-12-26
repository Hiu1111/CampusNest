import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { conversation } from "../src/lib/conversation";
import { recentSearches, savedHomes } from "../src/lib/saved";

configure({ asyncUtilTimeout: 5_000 }); // the default second is too short on a busy machine

// jsdom has no layout, so it lacks these browser features.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
Element.prototype.scrollIntoView ??= () => {};

afterEach(() => {
  cleanup();
  savedHomes.set([]);
  recentSearches.set([]);
  conversation.clear();
  vi.unstubAllGlobals();
});

// jsdom has <dialog> but not its methods. The browser tests cover the real ones.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
