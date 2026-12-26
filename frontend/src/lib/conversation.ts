import { useSyncExternalStore } from "react";
import type { AssistantReply } from "../types/api";

export interface Message {
  from: "you" | "app";
  lines: string[];
}

export interface Conversation {
  messages: Message[];
  /** The last reply, which holds the settings so far and any question still open. */
  last: AssistantReply | null;
  /** The next results should be explained in the conversation. */
  awaitingResults: boolean;
}

const KEY = "campusnest.conversation.v1";
const EMPTY: Conversation = { messages: [], last: null, awaitingResults: false };
const MAX_MESSAGES = 40;

// Kept for this tab only, so a reload doesn't lose the thread and closing it does.
let current = load();
const listeners = new Set<() => void>();

function load(): Conversation {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Conversation | null;
    const valid =
      kept &&
      Array.isArray(kept.messages) &&
      kept.messages.every(
        (m) => (m.from === "you" || m.from === "app") && Array.isArray(m.lines) && m.lines.every((l) => typeof l === "string"),
      ) &&
      (kept.last === null || typeof kept.last?.settings === "object");
    return valid ? kept : EMPTY;
  } catch {
    return EMPTY;
  }
}

function set(next: Conversation) {
  current = { ...next, messages: next.messages.slice(-MAX_MESSAGES) };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Blocked or full. It still works until the page closes.
  }
  listeners.forEach((l) => l());
}

export const conversation = {
  get: () => current,
  clear: () => set(EMPTY),
  update: (change: Partial<Conversation>) => set({ ...current, ...change }),
  say: (from: Message["from"], lines: string[]) =>
    lines.length > 0 && set({ ...current, messages: [...current.messages, { from, lines }] }),
};

export const useConversation = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
