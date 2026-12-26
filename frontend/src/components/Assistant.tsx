import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ApiError, askAssistant } from "../lib/api";
import { conversation, useConversation } from "../lib/conversation";
import { campusLabel } from "../lib/format";
import type { AssistantReply, StatedSettings } from "../types/api";

interface Props {
  /** What the search is set to now, or what has been said so far. */
  settings: StatedSettings;
  /** Whether results are on screen. */
  searched: boolean;
  /** null until the server says. Nothing can be sent before the page can say where it goes. */
  aiEnabled: boolean | null;
  onReply: (reply: AssistantReply) => void;
}

/** A conversation about the search. Every home, price and time it mentions comes from the results. */
export function Assistant({ settings, searched, aiEnabled, onReply }: Props) {
  const id = useId();
  const { messages, last } = useConversation();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    // A long answer is read from its start.
    const newest = log.current?.lastElementChild as HTMLElement | null | undefined;
    if (newest) log.current!.scrollTop = newest.offsetTop;
  }, [messages, busy]);

  async function send(said: string, given = settings, shown = said) {
    if ((!said.trim() && given === settings) || busy || aiEnabled === null) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    conversation.say("you", [shown.trim()]);
    setText("");
    try {
      const reply = await askAssistant(
        { text: said.trim(), settings: given, asked: last?.action === "confirm" && searched ? null : (last?.ask ?? null), searched },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      conversation.update({ last: reply });
      conversation.say("app", reply.reply ? [reply.reply] : []);
      onReply(reply);
    } catch (problem) {
      if (controller.signal.aborted) return;
      setError(problem instanceof ApiError ? problem.message : "We couldn’t read that.");
      setText(said);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void send(text);
  }

  const answer = (words: string) => {
    input.current?.focus();
    void send(words);
  };
  // A search from the form or a link leaves the question about the last one behind.
  const confirming = last?.action === "confirm" && !searched;
  const choices = last?.campus_choices ?? [];
  const suggestions = searched && !last?.options.length ? STARTERS : confirming ? [] : (last?.options ?? []);
  return (
    <div>
      {messages.length > 0 && (
        <div
          ref={log}
          role="log"
          aria-label="Conversation"
          tabIndex={0}
          className={`relative mb-3 flex flex-col gap-3 overflow-y-auto rounded-control ${searched ? "max-h-52" : "max-h-96"}`}
        >
          {messages.map((m, i) => (
            <div
              key={i}
              className={
                m.from === "you" ? "max-w-[85%] self-end rounded-panel bg-mist px-4 py-2.5" : "max-w-[42rem] pr-4"
              }
            >
              <span className="sr-only">{m.from === "you" ? "You: " : "CampusNest: "}</span>
              {m.lines.map((line, n) => (
                <p key={n} className="not-first:mt-1.5 wrap-anywhere">
                  {line}
                </p>
              ))}
            </div>
          ))}
        </div>
      )}
      {confirming && !busy && (
        <div className="mb-4 flex flex-wrap items-end justify-between gap-x-8 gap-y-3 border-l-2 border-forest pl-4">
          <ul aria-label="Your search so far" className="font-semibold">
            {last.summary.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {last.options.map((words) => (
            <button key={words} type="button" className="btn-primary" onClick={() => answer(words)}>
              {words}
            </button>
          ))}
        </div>
      )}
      {choices.length > 0 && !busy && (
        <div role="group" aria-label="Which campus?" className="mb-3 flex flex-wrap gap-2">
          {choices.map((campus) => (
            <button
              key={campus.id}
              type="button"
              className="btn-secondary text-left leading-tight"
              onClick={() => void send("", { ...last!.settings, campus_id: campus.id }, campusLabel(campus))}
            >
              <span>
                {campusLabel(campus)}
                <span className="block text-sm font-normal text-muted">
                  {campus.city}, {campus.state}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <label htmlFor={`${id}-text`} className="sr-only">
          {searched ? "Change this search in your own words" : "Describe what you want"}
        </label>
        <input
          ref={input}
          id={`${id}-text`}
          className="field"
          type="text"
          autoComplete="off"
          enterKeyHint="send"
          maxLength={500}
          aria-describedby={`${id}-hint`}
          placeholder={
            messages.length > 0
              ? "Type your answer or a change"
              : searched
                ? "Ask for cheaper homes, another area or a comparison"
                : "I’m starting at NYU Tandon with a $1,500 budget and two roommates"
          }
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // On the home page this sits inside the search form, which Enter would submit.
            if (e.key === "Enter" && !e.nativeEvent.isComposing) submit(e);
          }}
        />
        <button type="button" className="btn-secondary shrink-0" disabled={busy || aiEnabled === null} onClick={submit}>
          {busy ? "Reading…" : "Send"}
        </button>
      </div>
      {suggestions.length > 0 && !busy && (
        <div role="group" aria-label="Suggestions" className="mt-1 flex flex-wrap gap-x-5">
          {suggestions.map((words) => (
            <button key={words} type="button" className="link text-[0.9375rem]" onClick={() => answer(words)}>
              {words}
            </button>
          ))}
        </div>
      )}
      <p id={`${id}-hint`} className={`note mt-1 ${searched && !aiEnabled ? "sr-only" : ""}`}>
        {aiEnabled === null
          ? "Checking how this will be read…"
          : aiEnabled
            ? "Messages we can’t read by rule are sent to Anthropic’s AI, so leave out personal details."
            : "It follows fixed rules and doesn’t use AI, so short, plain sentences work best."}
      </p>
      {error && (
        <p role="alert" className="mt-2 font-semibold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

const STARTERS = ["Show me cheaper homes", "Explain the trade-offs"];
