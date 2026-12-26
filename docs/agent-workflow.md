# How the agents work

A search runs through a [LangGraph](https://langchain-ai.github.io/langgraph/) workflow of five agents.
**They are rule-based.** None is an AI model deciding things. One, the Recommendation Agent, can ask a
model to word a few notes after everything is decided, and that is off by default.

```text
Campus -> Housing -> Transportation + Budget, together -> Recommendation
```

| Agent | What it does | Existing code it uses | Tries, time limit |
|---|---|---|---|
| Campus | Finds the exact campus. If several match, the search stops and asks | Campus catalog | 2, 2 s |
| Housing | Gets listings from the active source, drops any from another source, removes duplicates | Listing providers, `deduplicate` | 1, 10 s |
| Transportation | Picks the homes worth a lookup, estimates commutes, checks each answer fits the search | `shortlist`, routing | 1, 9 s |
| Budget | Adds up known costs, splits a whole home between roommates and lists what is unknown | `calculate_budget` | 2, 5 s |
| Recommendation | Applies every filter, scores, ranks, explains | `build_response` | 2, 20 s |

The code is in `backend/app/agents`: `contracts.py` (what each agent gets and returns), `agents.py`
(the agents) and `workflow.py` (the graph, time limits, retries and logs).

## Shared state

Each agent writes one part of the state and reads what earlier ones wrote. Database connections and API
clients are kept outside the state. Nothing is saved after the search, except the listings, routes and
request counts that were already being saved.

Transportation runs beside Budget, so it can't wait for Budget's answer. It works out known costs with the same
function to choose which homes to look up. That costs about 2 ms and no requests.

## When something fails

| Failure | Result |
|---|---|
| Campus unclear | Search stops before any request is spent. The API returns the choices |
| Housing fails | A clear error, never an empty or demo result |
| Transportation fails or is late | Homes that pass the other limits stay listed, unscored, with "Commute unknown" |
| Budget fails twice | A clear error. Without costs, no limit can be checked |
| Recommendation fails twice | A clear error |
| AI fails, is slow or is over its limit | The standard explanations, which are always shown anyway |

Housing and Transportation aren't retried by the workflow. Their client already handles retries inside
the request limits, so trying again could spend more. An agent that runs late can't be stopped, only
left behind; its request still counts, and any result it gets is saved for next time.

## Progress and logs

`POST /api/search/stream` sends one JSON object per line as each agent starts and finishes, then the
result. The page shows only those reports. `POST /api/search` gives the same result in one piece, with
the reports in `agent_runs`.

The backend also prints one line per agent, starting with `campusnest.agents`: search ID, status, time,
tries, counts and an error code. Preferences and addresses are never in it. LangGraph's optional tracing
service, LangSmith, is switched off in code so searches aren't sent there.

## Optional AI

Off unless `LLM_PROVIDER=anthropic`. **It has never been run against the real service**, because no key
was available; tests use a scripted stand-in.

**Notes on the top homes.** One request per search, for at most five homes. The model gets each home's
cost, what is left in the budget, commute, travel mode, housing type and unknown costs. It never gets a title,
address or other listing text, so a listing can't slip it instructions. A note is dropped if it:

- has a price, time or other number that isn't that home's, or a number written as a word
- leaves out that a cost is unknown
- compares homes, or mentions safety, the area, links, contact or anything else we didn't send
- is for a home we didn't ask about

The checks compare figures and words. They can't catch every misleading sentence. Notes can't change
the filters, score or order.

**Reading what students write.** The conversation is not a sixth agent. It works without AI, using rules
for common phrases, and it only sets up searches for the five agents. With AI on, the text goes to Anthropic, and the page says so. The model only
fills what the rules couldn't, and only with numbers the student wrote. Before the first search it lists
what it understood, and the student says yes.

The default model, Claude Opus 5.6, requires Anthropic to keep requests for 30 days.

**Limits.** `LLM_DAILY_LIMIT` requests in 24 hours (default 50), no retries, two at a time, 13 seconds each.
Notes for the same homes and settings are reused until the server restarts.

## Results

See [evaluation.md](evaluation.md) for measured accuracy, time and failure handling. In short: same
results as the plain pipeline, a few milliseconds slower, and better behavior when something breaks.
