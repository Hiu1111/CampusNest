import type {
  AgentRun,
  AssistantReply,
  AssistantTopic,
  Campus,
  CampusSearchResponse,
  Health,
  ImportResult,
  ImportRowError,
  Listing,
  SearchEvent,
  SearchPreferences,
  SearchResponse,
  StatedSettings,
} from "../types/api";

const BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";
// Long enough for a free server to wake up, which takes about a minute.
const TIMEOUT_MS = 75_000;
// The agents may take 10 s for listings, 9 s for commutes and 20 s to rank with AI notes.
// The rest is for waking up.
const SEARCH_TIMEOUT_MS = 100_000;
const TOO_LONG = "The CampusNest server took too long to answer.";

/** An error whose message is safe and useful to show to the user. */
export class ApiError extends Error {}

/** The server rejected an import file. Nothing was stored. */
export class ImportError extends ApiError {
  constructor(
    message: string,
    readonly rows: ImportRowError[] = [],
  ) {
    super(message);
  }
}

async function send(
  path: string,
  init: RequestInit,
  signal: AbortSignal,
  timeout = AbortSignal.timeout(TIMEOUT_MS),
): Promise<Response> {
  try {
    return await fetch(BASE_URL + path, { ...init, signal: AbortSignal.any([signal, timeout]) });
  } catch {
    throw new ApiError(
      timeout.aborted
        ? TOO_LONG
        : "We couldn’t reach the CampusNest server.",
    );
  }
}

async function request<T>(path: string, init: RequestInit, signal: AbortSignal): Promise<T> {
  const response = await send(path, init, signal);
  check(response);
  return response.json() as Promise<T>;
}

function check(response: Response) {
  if (response.status === 429) {
    const wait = Number(response.headers.get("Retry-After")) || 60;
    throw new ApiError(
      `There were too many searches from your network in the last minute. Wait ${wait} seconds and try again.`,
    );
  }
  if (response.status === 404) throw new ApiError("That campus isn’t in our catalog. Choose another one.");
  if (response.status === 422) throw new ApiError("Some of these search settings aren’t valid. Edit the search and try again.");
  if (!response.ok) throw new ApiError("The CampusNest server had a problem.");
}

export const fetchCampuses = (query: string, signal: AbortSignal) =>
  request<CampusSearchResponse>(`/api/campuses?q=${encodeURIComponent(query)}`, {}, signal);

export const fetchCampus = (id: string, signal: AbortSignal) =>
  request<Campus>(`/api/campuses/${encodeURIComponent(id)}`, {}, signal);

const postJson = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** Searches, reporting each agent as it starts and finishes. */
export async function runSearch(
  preferences: SearchPreferences,
  signal: AbortSignal,
  onAgent: (run: AgentRun) => void,
): Promise<SearchResponse> {
  const timeout = AbortSignal.timeout(SEARCH_TIMEOUT_MS);
  const either = AbortSignal.any([signal, timeout]);
  const response = await send("/api/search/stream", postJson(preferences), either, timeout);
  check(response);
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      pending += value ?? "";
      const lines = pending.split("\n");
      pending = lines.pop()!;
      for (const line of lines) {
        const event = JSON.parse(line) as SearchEvent;
        if (event.type === "result") return event.data;
        if (event.type !== "agent") throw new ApiError(event.message);
        onAgent(event.run);
      }
      if (done) break;
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(timeout.aborted ? TOO_LONG : "We lost the connection during this search.");
  }
  throw new ApiError("We lost the connection during this search.");
}

export interface AssistantTurn {
  text: string;
  settings: StatedSettings;
  asked: AssistantTopic | null;
  /** Whether results are already on screen. */
  searched: boolean;
}

/** Reads one message into search settings. It never searches. */
export const askAssistant = (turn: AssistantTurn, signal: AbortSignal) =>
  request<AssistantReply>("/api/assistant", postJson(turn), signal);

/** Current details of saved homes. Any that are missing are gone from our listings. */
export const lookupListings = (ids: string[], signal: AbortSignal) =>
  request<{ listings: Listing[] }>("/api/listings/lookup", postJson({ ids }), signal);

export const fetchHealth = (signal: AbortSignal) => request<Health>("/health", {}, signal);

export async function importListings(
  file: File,
  sourceName: string,
  signal: AbortSignal,
): Promise<ImportResult> {
  const query = new URLSearchParams({ source_name: sourceName, permission_confirmed: "true" });
  const response = await send(
    `/api/import/listings?${query}`,
    {
      method: "POST",
      // Set from the name: browsers disagree about the type of a .csv file.
      headers: {
        "Content-Type": file.name.toLowerCase().endsWith(".json") ? "application/json" : "text/csv",
      },
      body: file,
    },
    signal,
  );
  if (response.ok) return response.json() as Promise<ImportResult>;
  const detail: unknown = await response.json().then(
    (body) => (body as { detail?: unknown }).detail,
    () => null,
  );
  if (typeof detail === "string") throw new ImportError(detail);
  if (detail && typeof detail === "object" && "message" in detail && "errors" in detail) {
    const rejected = detail as { message: string; errors: ImportRowError[] };
    throw new ImportError(rejected.message, rejected.errors);
  }
  throw new ImportError("The import failed. Nothing was stored.");
}
