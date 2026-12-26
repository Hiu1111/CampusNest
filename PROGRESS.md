# CampusNest progress

Brief: [CampusNest_Build_Plan.md](CampusNest_Build_Plan.md)

| Phase | Status |
|---|---|
| 1. Foundation and working demo | Complete, 2026-12-25 |
| 2. Real housing data and normalization | Complete, 2026-12-25, with live data off |
| 3. Commute, budget, matching, map | Complete, 2026-12-25 |
| RentCast live listings, before Phase 4 | **Complete, 2026-12-25.** Tested live at all 7 campuses |
| Live commute times, before Phase 4 | **Complete, 2026-12-25.** Tested live at all 7 campuses |
| 4. Multi-agent orchestration | **Complete, 2026-12-25.** Optional AI built, never run live |
| 5. Usability, deployment, pilot | **Built and tested, 2026-12-25.** [Published](https://github.com/Hiu1111/CampusNest), no pilot yet |
| Redesign | **Complete, 2026-12-25.** Same features, new interface |
| Second redesign | **Complete, 2026-12-26.** Photo-led homepage and campus browsing, same features |
| 6. Nationwide search, roommates, conversation | **Complete, 2026-12-26.** Live on the demo site |
| Demo site | **[Live](https://campusnest-demo.onrender.com), 2026-12-26.** Render's free plan, fictional data only |

## Phase 6 checklist

- [x] Search about 4,000 U.S. campuses from federal data, plus 10 second campuses. An unclear name always asks
- [x] Budget for one person, 0 to 5 roommates, own or shared bedrooms. Whole homes are split evenly, rooms never are
- [x] A home whose rent might be for one room isn't split. Unknown fees and utilities stay unknown
- [x] Conversation that asks, confirms, searches and takes follow-ups: cheaper, area, commute, compare, explain
- [x] Shorter cards, a details view with whole-home and one-person costs, comparison from results and saved homes
- [x] Google search for an exact address when there is no original link. Never for demo homes
- [x] "Find more listings" links, apart from results. Zillow left out because its terms don't allow our links
- [x] 10 more demo homes: 3-bedrooms near NYU, Boston and Storrs, and homes near UC San Diego and USC
- [x] Still five rule-based agents, no AI, nothing paid
- [x] Checked by eye at 320, 390, 768, 1024, 1440 and 1920 pixels wide

### Checks for five campuses

| Campus | Found by | Demo homes | Live homes, $ and minutes |
|---|---|---|---|
| UConn Storrs | "UConn Storrs" | Yes | Not repeated. Tested live on 2026-12-25 |
| NYU Tandon | "NYU Tandon" | Yes | 2 roommates, $1,500: 5 three-bedrooms. Cheapest seen $998 each, 11 min |
| Northeastern Boston | "Northeastern Boston" | Yes | Not repeated. Tested live on 2026-12-25 |
| UC San Diego | "UCSD", "UC San Diego" | Yes | 2 roommates, $1,600, 40 min: 4 three-bedrooms, such as $1,400 each, 27 min |
| USC | "USC" asks which: Southern California or South Carolina | Yes | Alone, $1,800: studios from $835, 17 to 21 min |

The live check used 2 RentCast requests (13 of 40 so far) and 4 Transitous lookups, all free. It ran by mistake:
a check meant for demo mode picked up the live settings. The results were kept as this validation, and every later
check forced demo mode. Fees are unknown for all of these homes, so none is a confirmed fit.

### Final checks, 2026-12-26

| Check | Result |
|---|---|
| Backend tests, types | 534 passed; no type errors |
| Frontend tests, types, build | 80 passed; no errors |
| Browser tests | 26 passed, 1 skipped (keyboard test on a phone) |
| Agent evaluation | 30 of 30 demo searches, 0 errors in 36 larger ones |
| Conversation | New phrases: 21 of 32 at first. All 138 after fixes |

### Phase 6 on the public site, 2026-12-26

- [x] Server and website deployed by hand to the same free Render services. Auto-deploy is still off
- [x] Browser tests against the public site: 25 passed, 1 skipped (keyboard test on a phone)
- [x] Five campuses viewed at 390, 768 and 1440 pixels wide. No sideways scrolling, no page errors
- [x] The website contacts only itself, its own server and OpenStreetMap
- [x] Outside links opened: Roomies in La Jolla, Apartments.com in La Jolla, Los Angeles and Athens, GA, and a Google search of ucsd.edu
- [x] No keys, contact details, email addresses, local paths or source maps in the public files or answers
- [x] The server refuses to start with RentCast, Transitous, AI or any API key. Imports are blocked, API docs are hidden
- [x] Visitor limit: 60 searches a minute allowed, the next 15 refused, even with faked addresses
- [x] Render: Hobby plan, no card on file, $0.00 this month. RentCast and Transitous counts unchanged

## Demo site checklist

- [x] Both parts deployed on Render's free plan, with no outside services and no keys
- [x] Browser tests run against the public site. Found and fixed: searching right after "Edit search" failed while a
  slow server was still sending the campus name
- [x] Visitor limit measured on Render and fixed: `TRUSTED_PROXIES` had to be 3, not 1
- [x] Public files and answers checked for keys, contact details, source maps and local paths: none
- [x] Auto Sync is off, so a change on GitHub doesn't deploy itself
- [x] Sleeping server: after 20 idle minutes the page showed in 1 second, said why it was waiting, and four visits
  at once were ready by themselves in 18 seconds
- [x] Second redesign deployed, and the browser tests pass against the public site: 21 passed, 1 skipped

## Second redesign checklist

- [x] Drawn buildings and beige removed: white pages, dark type, forest green, a serif for headlines
- [x] Homepage led by a neighborhood photo and one large campus search, with four short filters beside it
- [x] Seven campuses to browse by photo. Each opens its homes with the filters already set
- [x] Eight photos under Creative Commons licenses, each license checked at its source and credited on `/credits`
- [x] Campus photos never sit where a home's photo would, and say what they show
- [x] Homes without a photo get a small map of the spot, or a circle when only the neighborhood is known
- [x] "What you'll see" and other explaining text removed; demo and data warnings kept
- [x] Checked by eye at 320, 390, 768, 1024, 1440 and 1920 pixels wide

## Redesign checklist

- [x] Weaknesses found first: every home in its own rounded box, pill badges everywhere, stock icons, the map
  squeezed beside the list, a long form before the first search, five agents' details shown to everyone, and phones
  getting the desktop layout stacked
- [x] One set of colors, type sizes and shapes in `index.css`; shared parts in `components/ui.tsx`
- [x] Homepage, results, cards, comparison, saved, import, loading, empty and error pages redesigned
- [x] Phones: list and map take turns, filters fold into one line, comparison fits without sideways scrolling
- [x] Search progress is one plain line and five parts; each agent's report opens on request
- [x] All warnings kept: demo data, provisional scores, unknown fees, listing dates, missing transit
- [x] Every page checked by eye at 390 and 1366 pixels wide; home and results also at 320, 768, 1024 and 1920
- [x] Real saved listings checked without using a request
- [x] Demo site locked to fictional data with `DEMO_ONLY`, and rehearsed with Render's settings

## Phase 5 checklist

- [x] Saved homes and recent searches in the browser, with remove and clear; damaged data is ignored
- [x] Saved page says whether each home is still listed and whether its rent changed, without using requests
- [x] Copy link: shares the search settings and nothing else
- [x] Optional feedback link, off until an address is set
- [x] Accessibility: axe finds nothing on the main pages, on desktop and phone sizes; keyboard-only search tested
- [x] Performance: first page needs 102 kB of code instead of 145 kB; results of 500 homes sent as about 36 kB
  instead of 778 kB; page jumping cut from 0.39 to 0.02 on phones
- [x] Security review in [SECURITY.md](SECURITY.md): rate limits, size limits, safe errors, content policy
- [x] MIT license; local Git repository; a check that blocks private files and contact details
- [x] GitHub Actions, Dockerfile and Render blueprint written
- [x] README with diagrams, screenshots and results; architecture, deployment and pilot guides
- [x] Published at <https://github.com/Hiu1111/CampusNest> after a review of every file, commit and screenshot
- [x] CI passes on GitHub, including the first build of the Docker image
- [x] Two tests that failed only on GitHub's slower machines fixed: both acted before the page was ready
- [ ] The pilot: see the [launch checklist](docs/launch-checklist.md)

## Phase 4 checklist

- [x] LangGraph workflow of five agents over the existing services; Budget and Transportation run together
- [x] Typed input and output for each agent; one shared state
- [x] Time limits and bounded retries; each agent's failure tested, with partial results where safe
- [x] An unclear campus stops the search and asks, before any request is spent
- [x] Live progress from real agent reports; "How this search ran" on finished searches
- [x] One log line per agent, without preferences or addresses
- [x] "Describe what you want" fills in the form using rules, no AI needed
- [x] Optional AI notes and reading, off by default, with a daily limit and figure-by-figure checks
- [x] 27 scenarios with separately worked-out answers; benchmark in [docs/evaluation.md](docs/evaluation.md)
- [x] Checked in Chrome with real saved listings at 3 campuses: same results as before Phase 4
- [ ] AI against the real service: needs a key or sign-in from the owner

## RentCast checklist

- [x] Limit of 40 requests in any 31 days, never above the free 50, counted across restarts
- [x] One request per campus per week; saved results; no retries or second pages
- [x] Key read from `.env` by the backend only; never in responses, logs, errors or the database
- [x] Cards show source, last-seen and first-listed dates, contact details, and what is unknown
- [x] No original link is ever made up; the card says RentCast doesn't give one
- [x] Results page handles 500 homes: 20 at a time, and crowded map markers zoom in
- [x] "Entire home" housing type added, since RentCast has only whole homes
- [x] Refused key handled with the real service: clear error, no demo homes, no more requests
- [x] Live test at all 7 campuses, every shown field compared with RentCast's data
- [x] Found in real data and fixed: NYU Tandon filled with Manhattan homes; single rooms shown as
  whole apartments; offices shown as studios; homes repeated under two town names; whole-building
  bedroom counts; evening fetches dated tomorrow

## Commute checklist

- [x] Transitous policy reviewed; owner confirmed non-commercial use and publishing the code
- [x] Limits: 100 requests in any 24 hours, 1,000 in 31 days, one per search, a pause after failures
- [x] Only the 20 most promising addresses are looked up, never the whole list
- [x] Fixed: refreshing one search used to look up another 20 homes each time
- [x] Rent-only budget; known fees it leaves out are still shown
- [x] Provisional scores, in their own section, naming the unverified costs
- [x] Missing transit routes explained, with driving and walking offered
- [x] Live test: walking, transit and driving at all 7 campuses
- [x] Found live and fixed: no drives to the Oakland campus; a 105-minute ride offered for a 31-minute
  walk; slow driving lookups; walks labeled as transit; a doubtful $519 home ranked first
- [x] Connecticut's missing local buses disclosed, and never used to rule a home out
- [x] License file
- [x] Public repository

## Phase 3 checklist

- [x] Phase 2 rechecked first: every test passed before any change
- [x] Commute adapter for walking, driving and transit, with saved results and a 20-home limit
- [x] Budget: rent, fees, utilities, known total, unknowns; one-time costs kept separate
- [x] Budget can cover rent and fees, or utilities too
- [x] Match score with three priorities, visible arithmetic and a plain-language reason
- [x] Map with campus and homes, linked to the cards both ways; List/Map switch on phones
- [x] Filters on the results page; sort by match, cost, commute or move-in date
- [x] Compare up to three homes
- [x] Real commute times in use: see the commute checklist

## Phase 2 checklist

- [x] Phase 1 rechecked first: every test passed before any change
- [x] `ListingProvider` and `CampusProvider` interfaces; demo, imported and catalog versions
- [x] CSV/JSON import with row-by-row errors, size limits and a permission check
- [x] Import page in the app, shown in imported mode only
- [x] SQLite storage, created automatically
- [x] Rent quoted by week, two weeks, month or year, compared as monthly
- [x] Duplicates by source ID, then by full address; distinct units kept
- [x] Source name, original link, check date, and stale and unavailable handling
- [x] Shared client for live APIs: paging, monthly allowance, rate limit, timeouts, retries, cache
- [x] Source failures shown as errors or partial results, never as empty or demo results
- [x] Provider research in [docs/providers.md](docs/providers.md)
- [x] Live provider: RentCast, built after Phase 3
- [ ] Geocoding adapter: not built, because there are no credentials

## Phase 1 checklist

- [x] React + TypeScript + Vite + Tailwind frontend; FastAPI + Pydantic backend
- [x] API types in `backend/app/models/schemas.py`, mirrored in `frontend/src/types/api.ts`
- [x] Endpoints: `/health`, `/api/campuses`, `/api/search`, `/api/listings/{id}`
- [x] CORS limited to configured origins; `.env.example`
- [x] Catalog of 7 campuses; 20 demo rows, including 1 duplicate and rows with missing data
- [x] Search form: campus, budget, commute, travel mode, housing type, move-in date, bedrooms
- [x] Campus must be chosen explicitly, even when only one matches
- [x] Results: cards, sorting, loading, empty, no-coverage, error and retry states
- [x] Clearly labeled "Map not available yet" panel
- [x] Demo label on every page and every listing card; no outbound listing links
- [x] Edit search and browser Back both restore the settings
- [x] Keyboard-operable picker, labels, visible focus, focus moved on page change
- [x] README

## Checks run on 2026-12-25, after Phase 5

| Check | Result |
|---|---|
| Backend tests (pytest) | 342 passed, on Python 3.12 and 3.13 |
| Backend types (mypy) | Clean |
| Frontend tests (Vitest) | 63 passed |
| Frontend types and production build | Clean |
| Browser tests (Playwright, Chrome, production build) | 22 passed on desktop and phone sizes; 1 skipped: keyboard-only on a phone |
| Known flaws in packages | None found by pip-audit and npm audit |
| Server image, rehearsed without Docker | Clean install starts in production mode, `/docs` is off, search 61 in a minute is refused |
| Benchmark | From Phase 4; the 27 scenarios were rerun as tests and still pass |
| Clean copy from Git | Installs from the README steps on Python 3.13; backend and frontend tests and the build pass |
| Private data in Git | None: no keys, `.env`, databases, contact details or real listings. Planted ones were blocked |
| Real saved RentCast data | Saved homes checked at desktop and phone size. No requests used: RentCast 11, Transitous 68 |

**Phase 4 and live limits:** one Transitous request was spent by accident, when a quick check ran with the live
settings. That made 68. All tests and the benchmark use simulated services, and RentCast stayed at 11.

**Commute live test, 2026-12-25:** 67 requests to Transitous, including experiments and checks, within the
limit of 100 a day. Repeat searches sent none. RentCast stayed at 11. Results by campus are in
[docs/providers.md](docs/providers.md).

**Commute simulation, earlier:** the real saved homes for all 7 campuses were searched against a simulated
travel time service in a scratch copy. Each search sent one request for 20 addresses. The pages were
viewed at desktop and phone size. The times were invented, so this says nothing about real commutes.

**RentCast live test, 2026-12-25:** 11 of our 40 requests used. 3 were refused because the key wasn't
active yet; it worked about 11 minutes after it was saved. 8 succeeded: one per campus, and a second for Tandon after
its area changed. Repeat searches and restarts sent nothing. All 7 campuses were viewed at desktop and
phone size in Chrome. Results by campus are in [docs/providers.md](docs/providers.md).

Not checked: commute times against a second routing service, whether RentCast's homes are really
available, how the app behaves at the real 40-request limit (tested with a simulated one), screen readers,
a physical phone, Safari, Firefox. Import was tested with made-up rows titled "TEST ONLY".

## Decisions

### Phase 1

- **Budget compares rent plus known required fees.** Utilities are shown but not counted. This is
  the default the brief sets for Phase 3.
- **Unknown is never a fit.** If required fees, commute, or a requested move-in date or bedroom
  count is unknown, the listing is kept apart from confirmed fits.
- **`rent_scope` added to Listing** (`per_person` or `whole_unit`) so a room's rent is never
  confused with a whole apartment's.
- **Search settings live in the URL.** Refresh and Back work. A link with a bad value is refused
  instead of being quietly changed.
- **Campus coordinates** were looked up in OpenStreetMap on 2026-12-25, not typed from memory.
- **Simple filtering came forward from Phase 3** so that every form control works. Scoring did not.
- **Search response leaves out score and agent summary.** Neither exists yet, and placeholders
  would suggest they do.
- **Only variables in use** are in `.env.example`.

### Phase 2

- **One source at a time**, set by `LISTING_MODE`, so demo and real listings can't mix.
- **RentCast is recommended, not integrated.** It is the only self-serve listing API found that
  allows public display.
- **An import is all or nothing.** One bad row saves nothing, so a file is never half loaded.
- **The import file is sent as the raw request body**, which avoids an extra dependency and means
  other websites can't trigger an import.
- **Candidates are within 10 straight-line miles.** That distance is never shown as a commute.
- **"Stale" means checked over 14 days ago.** The demo is exempt.
- **The API request count and cache are saved in SQLite**, so a restart can't overspend.
- **Standard-library `sqlite3`** rather than an ORM; there are three small tables.

### Phase 3

- **Transitous for commute times, off by default in `.env.example`.** It is the only free service found with all three
  travel modes. The owner accepted its conditions on 2026-12-25, and it is on in this computer's `.env`.
- **Demo homes keep made-up times** even when Transitous is on. A real route to a fictional home
  would mislead.
- **No commute, no score.** At first unknown costs also meant no score; the owner then asked for
  provisional ones, which leave unknown costs out and are never called fits, best or cheapest.
- **Priorities weigh cost and commute 50/50, 70/30 or 30/70.** The brief sets 50/50; the other two
  answer the request to include user preferences.
- **Demo homes sit at the middle of their neighborhood** (OpenStreetMap), with dashed markers.
- **Markers that would overlap share one marker.** Clicking it steps through the homes.
- **Leaflet used directly**, without a React wrapper, to keep dependencies few.
- **Database version 2** adds saved routes. A Phase 2 database upgrades itself and keeps its data.

### Phase 4

- **The agents are rule-based, and the app says so.** Costs, commutes and ranking never come from a model.
- **The plain pipeline stays** as `run_search`, sharing its steps with the agents. It is the benchmark's baseline.
- **Results stream over one request** instead of polling, so nothing about a search has to be stored.
- **The workflow never retries a paid or limited service.** The client already retries inside the limits.
- **If Budget fails, nothing is recommended,** because no budget limit could be checked.
- **The AI gets no listing text at all,** which is safer than asking it to ignore instructions in it.
- **AI notes are added beside the standard explanation,** never instead of it.
- **LangSmith tracing is switched off in code,** so a setting on the computer can't send searches out.

### Phase 5

- **Saved homes are copies** with the day they were saved, so nothing depends on an account or our database.
- **Changing a filter updates the recent search** instead of adding one for every change.
- **Rate limits are kept in memory.** Visitors' addresses are never written down. This means one backend process.
- **Faked visitor addresses are ignored** unless `TRUSTED_PROXIES` says how many proxies to believe.
- **Live mode in production needs a full database path,** because losing the request count could cost money.
- **Browser tests use the production build.** That caught a font the content policy blocked.
- **Commits use a GitHub no-reply address,** not the owner's email.
- **Render** was chosen because one file describes both parts and a demo costs nothing.

### Redesign

- **Photos show places, never homes for rent.** A stock interior next to a listing would mislead, so a home without its
  own photo gets a map instead.
- **The campus list is also in the page,** so it can be browsed while a sleeping server starts. A test keeps it equal
  to the server's list.
- **Cost and commute are drawn against the student's own limits,** because "how much room is left" is the question.
- **"Lowest" and "Shortest" appear in the comparison only when every value is known.**
- **Two fonts, no icon or component library added.** The serif is for headlines only.
- **Movement is short and stops** for people who ask their device for less motion.
- **The page waits up to 75 seconds for the server and says why,** because a free demo server sleeps.

### RentCast

- **Our own limit, because RentCast bills past 50 instead of stopping.** 40 leaves room for requests
  made elsewhere with the same account.
- **The count lives in `rentcast.db`,** apart from imported listings, so erasing those can't reset it.
- **Searches never change the request.** Budget and other filters run on saved results, so filtering
  costs nothing and RentCast never learns what a student wants.
- **HOA fees aren't treated as renter fees.** Fees stay unknown, so RentCast scores are provisional at most.
- **Browser tests start their own backend** and refuse to reuse a running one, which could be live.

## Known limits

- The workflow is a few milliseconds slower than the plain pipeline. Its gain is progress and recovery.
- AI notes and AI reading have never run against the real service. Quality, speed and cost are unknown.
- Checks on AI notes compare figures and words, so a misleading sentence could still pass.
- The conversation understands common phrases only, and only in English. It first got 21 of 32 new phrases right.
- Rent is split evenly. It doesn't check lease rules on how many people can live there, or who pays a deposit.
- Most schools have one campus point, from federal data that can be an office address. Seven were checked by hand and 10 looked up in OpenStreetMap.
- The area filter matches words in the address, so a neighborhood RentCast doesn't name won't be found.
- The comparison says "For the whole home" beside a split home's rent, but not beside its fees, utilities or one-time costs.
- Links to other sites aren't checked when shown. Small towns can lead to an empty or missing page.
- Nationwide choice makes RentCast's 40 requests a month easy to use up in live mode.
- The page never sends a campus name to the Campus Agent; the picker already asks. That path is API only.
- RentCast homes can't be confirmed fits, because it never gives required fees.
- Few homes near NYU or Boston fit the default $1,800 budget, because RentCast lists whole homes.
- Other rents may still be wrong or for one room, and some offices may remain. The checks catch only clear cases.
- RentCast can call a listing active long after it was first listed. The card shows both dates.
- RentCast and imported homes show "Commute unknown" and have no score while commute times are off.
- Transitous has no local bus schedules for the three UConn campuses.
- Driving times ignore traffic and parking, so they are optimistic.
- Homes outside a search's 20 addresses show "Commute unknown". Narrowing the filters checks others.
- OpenStreetMap's public tiles suit light use only. A public launch needs another tile host.
- Imported data has no delete button. Delete `campusnest.db` to clear it.
- Homes missing from a newer import stay until they look stale.
- One pytest warning: Starlette is deprecating `httpx` in its test client. No effect today.
- Browser tests run one at a time. With two, the second Chrome sometimes hung at launch, before
  opening a page. That is the likely cause of three one-off failures on 2026-12-25; not proven.
- Page speed was measured on this computer with a simulated slow connection, not on a deployed site.
- Saved homes stay in one browser. Clearing its data removes them.

## Remaining work

Everything left needs the owner's approval or action: the [launch checklist](docs/launch-checklist.md).
