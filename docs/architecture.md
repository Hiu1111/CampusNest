# Architecture

Two parts: a React website with no secrets, and a FastAPI backend that holds the keys, limits and saved data.

## A search, step by step

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as API
    participant W as Workflow
    participant D as SQLite
    participant R as RentCast
    participant T as Transitous
    B->>A: POST /api/search/stream
    A->>A: Rate limit, size limit, validation
    A->>W: Typed preferences
    W-->>B: Campus Agent done
    W->>D: Saved listings under 7 days old?
    opt None saved, and under the limit
        D->>D: Count the request first
        W->>R: One request
        W->>D: Save the answer
    end
    W-->>B: Housing Agent done
    par
        W->>D: Saved routes?
        opt Some missing
            W->>T: One request, 20 addresses at most
        end
    and
        W->>W: Add up costs
    end
    W-->>B: Transportation and Budget done
    W->>W: Filter, score, explain
    W-->>B: Result
```

In demo mode there are no outside requests at all.

**The conversation** is separate and stores nothing on the server. The browser sends each message with the settings so
far to `POST /api/assistant`. Rules in `services/assistant.py` read it and answer with new settings and one next step:
ask, confirm, search, sort, compare or explain. The page then runs an ordinary search. Prices and times in replies
come from those results.

**Campuses** come from three files in `backend/app/fixtures`: 7 checked by hand, 10 second campuses, and the federal
IPEDS list, built by `scripts/build_universities.py`. A name that fits several is never decided for the student.

## Where things are

| Part | Folder |
|---|---|
| API routes | `backend/app/api` |
| Rate limits, size limits, headers, safe errors | `backend/app/guard.py` |
| The five agents and their workflow | `backend/app/agents` |
| Filters, scores, costs, duplicates, commutes | `backend/app/services` |
| Listing sources and the shared client for outside services | `backend/app/services/providers` |
| Database and campus catalog | `backend/app/repositories` |
| Data contracts | `backend/app/models/schemas.py`, copied by hand to `frontend/src/types/api.ts` |
| Benchmark | `backend/evaluation` |
| Pages, parts and browser storage | `frontend/src/pages`, `components`, `lib` |

## Data contracts

- **Money** is whole cents. **Unknown is null**, never zero, and the page says "Not stated".
- **A listing** keeps the rent as quoted, the monthly figure, what the rent covers, its source and when it was
  checked.
- **A result** is a listing with its commute, costs, score, reasons and one of three states: a match, provisional
  (rent and commute fit, something else is unknown) or incomplete (not scored).
- **An agent run** says which agent, its status, time, tries and counts.

## Where data lives

| Data | Where | How long |
|---|---|---|
| Saved homes (up to 50), recent searches (6) | The student's browser | Until they remove them |
| RentCast answers and request count | `rentcast.db` | 7 days in use, up to 30 as a fallback; counts 31 days or more |
| Imported listings, routes, other counts | `campusnest.db` | Routes 7 days |
| Visitors' addresses | Memory, for rate limiting | Up to a minute |
| Search settings | The page's own address | Not saved by the backend |
| The conversation | The browser tab | Until the tab closes, or a search from the form |

A saved home is a copy from the day it was saved. The Saved page asks our own backend whether each one is still
listed and whether its rent changed. That never uses up a RentCast request.

## Main decisions

| Decision | Why |
|---|---|
| One listing source at a time | Demo and real homes can never mix |
| Rules decide, AI only words | Results can be checked and repeated |
| Request limits counted in SQLite before each request | A restart can't overspend |
| Progress sent over the search request itself | Nothing about a search has to be stored |
| No accounts | Nothing personal to protect or leak |
| One backend process, SQLite | Enough for a pilot. More than one would need shared limits and a database server |
| The map is downloaded separately | The first page needs 113 kB of code instead of 158 kB, compressed |

Measured accuracy, time and failure handling are in [evaluation.md](evaluation.md). Decisions by phase are in
[PROGRESS.md](../PROGRESS.md).
