import { useSyncExternalStore } from "react";

/** Something the student asked us to remember. Kept in this browser and never sent anywhere. */
export interface Store<T> {
  get: () => T[];
  /** False if the browser refused, such as in some private windows. Kept until the page closes. */
  set: (items: T[]) => boolean;
  subscribe: (listener: () => void) => () => void;
}

/** `read` turns one stored entry into a valid item, or null to drop it. */
export function createStore<T>(key: string, max: number, read: (value: unknown) => T | null): Store<T> {
  const listeners = new Set<() => void>();
  let lastText: string | null | undefined;
  let items: T[] = [];
  let unsaved = false;

  function get(): T[] {
    if (unsaved) return items;
    let text: string | null = null;
    try {
      text = localStorage.getItem(key);
    } catch {
      // Storage is blocked.
    }
    if (text !== lastText) {
      lastText = text;
      items = parse(text, read).slice(0, max);
    }
    return items;
  }

  return {
    get,
    set(next) {
      items = next.slice(0, max);
      try {
        const text = JSON.stringify(items);
        if (items.length) localStorage.setItem(key, text);
        else localStorage.removeItem(key);
        lastText = items.length ? text : null;
        unsaved = false;
      } catch {
        unsaved = true;
      }
      listeners.forEach((listener) => listener());
      return !unsaved;
    },
    subscribe(listener) {
      // Another tab changed it.
      const onStorage = (event: StorageEvent) => {
        if (event.key === key || event.key === null) listener();
      };
      listeners.add(listener);
      window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", onStorage);
      };
    },
  };
}

function parse<T>(text: string | null, read: (value: unknown) => T | null): T[] {
  if (!text) return [];
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) ? value.flatMap((entry) => read(entry) ?? []) : [];
  } catch {
    return [];
  }
}

export const useStore = <T>(store: Store<T>) => useSyncExternalStore(store.subscribe, store.get);
