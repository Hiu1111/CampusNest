# CampusNest

[![CI](https://github.com/Hiu1111/CampusNest/actions/workflows/ci.yml/badge.svg)](https://github.com/Hiu1111/CampusNest/actions/workflows/ci.yml)

Helps college students compare housing near a specific campus by monthly cost and commute, and shows
what each listing leaves out.

**[Try the live demo](https://campusnest-demo.onrender.com)** with fictional homes. The free server sleeps when nobody uses it, so the first
visit can take about a minute to start.

![The homepage: a photo of Boston rowhouses behind a campus search bar with budget, housing type and commute filters](docs/screenshots/search.png)

*All screenshots are from the live demo, taken 2026-12-26. Every home, price and commute time in them is fictional. The photos show real
campuses and neighborhoods, never a home for rent. A home without its own photo gets a small map instead.*

- **Find any U.S. campus** that grants degrees, about 4,000 of them. If a name fits several, you choose.
- **Share the rent:** set your own budget and roommates. Whole homes are split evenly, always with the full price shown.
- **Ask in plain words:** "NYU Tandon, $1,500, two roommates, 30 minutes by subway", then "only in Brooklyn" or "compare the best three". It follows rules, not AI.
- **See the real cost:** rent, required fees and utilities added up, with unknown costs named instead of guessed.
- **Understand the ranking:** a match score with visible arithmetic, a map, and a side-by-side comparison.
- **Look further:** links that open the same search on Roomies, Apartments.com, Google and your school's own site, kept apart from our results.
- **Save homes and return to recent searches.** No account: both stay in your browser.
- **Watch the search run:** five rule-based agents report what they are doing as they work.

**Status:** the demo is live on Render's free plan, with fictional data only. No students have used it yet. What's left before a
launch is in the [launch checklist](docs/launch-checklist.md).

| Mode | What it shows | Needs |
|---|---|---|
| **Demo** (default) | 30 fictional listings near 7 campuses, labeled everywhere | Nothing |
| **RentCast** | Real active listings from [RentCast](https://www.rentcast.io/api) | Your own free key |
| **Imported** | Listings from a CSV or JSON file you're authorized to use | The file |

One mode runs at a time, and one source never fills in for another. Real commute times and AI are separate and off by default.

## Install

You need Python 3.12 or newer and Node 22.22.2 or newer. Demo mode needs no keys.

```bash
git clone https://github.com/Hiu1111/CampusNest.git
```

```bash
cd CampusNest
```

```bash
python3 -m venv backend/.venv
```

```bash
backend/.venv/bin/pip install -r backend/requirements-dev.txt -c backend/constraints.txt
```

```bash
npm --prefix frontend ci
```

Start the backend in one terminal:

```bash
backend/.venv/bin/uvicorn app.main:app --app-dir backend --reload --port 8000
```

Start the frontend in another, then open <http://localhost:5173>:

```bash
npm --prefix frontend run dev
```

API docs are at <http://localhost:8000/docs>.

If you plan to commit, turn on the check that stops keys and private files:

```bash
git config core.hooksPath .githooks
```

## How it works

```mermaid
flowchart LR
    subgraph browser [Student's browser]
        ui[React app]
        local[(Saved homes and<br/>recent searches)]
    end
    subgraph server [FastAPI backend]
        guard[Rate limit and<br/>safety checks]
        agents[LangGraph workflow<br/>5 rule-based agents]
        db[(SQLite: saved listings,<br/>routes, request counts)]
    end
    ui <--> local
    ui -->|search| guard --> agents
    agents -->|live progress, then results| ui
    agents <--> db
    agents -.->|optional| rentcast[RentCast listings]
    agents -.->|optional| transitous[Transitous commutes]
    agents -.->|optional| claude[Claude wording]
    ui --> tiles[OpenStreetMap tiles]
```

### The agents

```mermaid
flowchart LR
    start([Search]) --> campus[Campus<br/>finds the exact campus]
    campus -->|several match| ask([Ask the student])
    campus --> housing[Housing<br/>gets and checks listings]
    housing --> transport[Transportation<br/>estimates commutes]
    housing --> budget[Budget<br/>adds up costs]
    housing -->|no listings| recommend
    transport --> recommend[Recommendation<br/>filters, scores, explains]
    budget --> recommend
    recommend --> done([Results])
```

The agents follow fixed rules; none is an AI model. If the optional AI is on, it only words short notes
after the ranking is final. More in [agent workflow](docs/agent-workflow.md) and
[architecture](docs/architecture.md).

![The record of a finished search, listing what each agent did](docs/screenshots/agents.png)

## Measured results

From `backend/evaluation`, using demo homes and simulated services on one laptop. These say nothing about
real listings or a deployed server. [Full report](docs/evaluation.md).

| | Plain pipeline | Agent workflow |
|---|---|---|
| Demo searches with every home in the right group | 30 of 30 | 30 of 30 |
| Homes wrongly shown or left out, 36 searches of 500 simulated homes | 0 | 0 |
| Explanations with only correct figures | 73 of 73 | 73 of 73 |
| Median time, 500 homes already saved | 15.4 ms | 18.0 ms |
| Median time, simulated service delays | 781 ms | 787 ms |
| Unexpected code errors, 4 kinds | 4 crashes | 0 crashes |

The agents don't make searches faster or more accurate. They add a few milliseconds, and in return the
student sees progress and most failures still give a usable answer or a clear message.

The conversation read 21 of 32 new phrases correctly on the first try. After fixes it reads all 138 test
phrases, but one person wrote them all, so expect it to miss some of what real students type.

## Screenshots

![A described search: the campus, budget, roommates and commute it understood, waiting for a yes](docs/screenshots/conversation.png)

![One home's details, with the whole home's costs beside one person's share](docs/screenshots/details.png)

![Browsing campuses by photo](docs/screenshots/campuses.png)

![Results near NYU Tandon in demo mode: filters on top, ranked homes on the left and a map on the right](docs/screenshots/results.png)

![Three homes compared side by side](docs/screenshots/compare.png)

![Two saved homes](docs/screenshots/saved.png)

On a phone, the list and the map take turns, and the filters fold into one line.

| Search | List | Map |
|---|---|---|
| ![Search on a phone](docs/screenshots/phone-search.png) | ![Results on a phone](docs/screenshots/phone.png) | ![Map on a phone with one home selected](docs/screenshots/phone-map.png) |

## Test

| What | Command |
|---|---|
| Backend tests | `(cd backend && .venv/bin/pytest)` |
| Backend types | `(cd backend && .venv/bin/mypy)` |
| Frontend tests | `npm --prefix frontend test` |
| Frontend types and build | `npm --prefix frontend run build` |
| Browser and accessibility tests | `npm --prefix frontend run e2e` |
| Agent benchmark, about 30 seconds | `(cd backend && .venv/bin/python -m evaluation.run)` |
| No private files in Git | `python3 scripts/check_private.py --history` |

No test uses a real outside service. The browser tests need Google Chrome and start their own servers, so
stop yours first. [GitHub Actions](.github/workflows/ci.yml) runs all of this except the benchmark, and
also builds the backend's Docker image.

## Show real listings from RentCast

1. Create an account at [app.rentcast.io](https://app.rentcast.io/app/api), choose the free
   **Developer** plan, and create an API key.
2. Copy `.env.example` to `.env` if you don't have one. Set `LISTING_MODE=rentcast` and put the key
   after `RENTCAST_API_KEY=`. Don't paste it anywhere else. Git ignores `.env`.
3. Restart the backend and search as usual.

**RentCast charges $0.20 for each request past 50 a month, without stopping you.** CampusNest stops
itself at 40 in any 31 days, and the setting can't go above 50. Only use this key here: requests made
elsewhere count toward the 50 but CampusNest can't see them. Never delete `rentcast.db`, which holds
the count. Details are in [providers](docs/providers.md#rentcast).

To see how many requests are counted now:

```bash
sqlite3 rentcast.db "SELECT COUNT(*) FROM provider_requests WHERE requested_at > unixepoch() - 31*86400"
```

## Import your own listings

1. Set `LISTING_MODE=imported` in `.env` and restart the backend.
2. Fill in [docs/listing-import-template.csv](docs/listing-import-template.csv). The columns are
   explained in [providers](docs/providers.md#import-file-format).
3. Open <http://localhost:5173/import>, name the source, confirm you have permission, and upload.

If any row has a problem, nothing is saved and the page lists what to fix. Listings are kept in
`campusnest.db`. To erase them, stop the backend and delete that file. Importing works only on your own
computer, never on a public site.

## Turn on real commute times

Commute times for RentCast and imported homes can come from [Transitous](https://transitous.org), a free
community service that needs no key. Turning it on sends home and campus coordinates, plus your
contact detail, to their server. Read [the conditions](docs/providers.md#commute-times) first: the
project must be open source and non-commercial.

In `.env`, set `ROUTING_PROVIDER=transitous` and `ROUTING_CONTACT` to an email address or website
they can reach you at. Restart the backend. Demo homes always keep their made-up times.

## Turn on AI (optional)

The app is complete without this. With it, Claude adds a short note to the top homes and helps read
described searches. Anthropic bills each use, separately from any claude.ai plan. It has not been tried
with the real service yet.

```bash
backend/.venv/bin/pip install -r backend/requirements-ai.txt -c backend/constraints.txt
```

1. Sign in with `ant auth login` ([Anthropic's CLI](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart)),
   or put an API key after `ANTHROPIC_API_KEY=` in `.env`. Don't paste it anywhere else.
2. Set `LLM_PROVIDER=anthropic` in `.env` and restart the backend.

What is sent, checked and limited is in [agent workflow](docs/agent-workflow.md#optional-ai).

## How the match score works

A home needs a known rent and commute, within your limits, to get a score:

- **Cost part** = 1 − monthly cost ÷ budget
- **Commute part** = 1 − minutes ÷ longest commute
- **Score** = 100 × the weighted sum: 50/50, or 70/30 toward whichever matters more to you

When fees, utilities you asked to count, or another detail is unknown, the home is listed apart under
"Fits on rent and commute" and its score is marked **provisional**. Unknown costs are left out, not
guessed, so the true score can only be lower. Nothing about who lives in an area is used.

## Configure

Defaults work without a config file. To change them, copy `.env.example` to `.env` in this folder.

| Variable | Default | Purpose |
|---|---|---|
| `LISTING_MODE` | `demo` | `demo`, `imported` or `rentcast`; anything else stops the backend at startup |
| `RENTCAST_API_KEY` | empty | Required for `rentcast`. Secret, backend only |
| `RENTCAST_MONTHLY_LIMIT` | `40` | Requests in any 31 days; 0 to 50 |
| `DATABASE_URL` | `sqlite:///./campusnest.db` | Where listings, routes and counts are saved; SQLite only |
| `ROUTING_PROVIDER` | `none` | `none` or `transitous` |
| `ROUTING_CONTACT` | empty | Required for `transitous`; sent with every request |
| `ROUTING_DAILY_LIMIT` | `100` | Travel time requests in any 24 hours; 0 to 500 |
| `LLM_PROVIDER` | `none` | `none` or `anthropic` |
| `ANTHROPIC_API_KEY` | empty | Secret, backend only. Empty uses an `ant auth login` sign-in |
| `LLM_MODEL` | `claude-opus-5-6` | Which Claude model |
| `LLM_DAILY_LIMIT` | `50` | AI requests in any 24 hours; 0 to 500 |
| `FRONTEND_ORIGIN` | `http://localhost:5173` | Exact addresses allowed to call the API, comma-separated |
| `APP_ENV` | `development` | `production` turns off `/docs` and importing, and refuses unsafe settings |
| `DEMO_ONLY` | `false` | `true` refuses to start if any outside service or API key is set. The Render demo uses it |
| `RATE_LIMIT_PER_MINUTE` | `60` | Searches from one address in a minute; lookups get 5 times as many |
| `TRUSTED_PROXIES` | `0` | Proxies in front of the backend. See [deployment](docs/deployment.md#visitor-addresses) |
| `VITE_API_BASE_URL` | `http://localhost:8000` | Where the frontend finds the API |
| `VITE_MAP_TILE_URL` | OpenStreetMap | Map background |
| `VITE_MAP_ATTRIBUTION` | OpenStreetMap credit | Credit for that background, as HTML |
| `VITE_FEEDBACK_URL` | empty | Adds a "Send feedback" link; `https://` or `mailto:` |

`VITE_` values are built into the website and public. Never put a secret in one.

## Deploy

[docs/deployment.md](docs/deployment.md) covers a free demo site and what a live one costs. The repository has
a [Dockerfile](backend/Dockerfile) and a [Render blueprint](render.yaml), with automatic deploys off.

## Limits

- Listings come from one source at a time and can be out of date. Nothing is verified: confirm everything with
  the lister.
- RentCast never gives required fees, so its homes can't be confirmed as full fits.
- Commute times are estimates and driving ignores traffic. Bus schedules are known to be missing in Connecticut and nine
  other states, and unchecked near most campuses.
- A campus is one point on the map. Most schools list only a main campus; 10 second campuses were added by hand. To add
  one, add a row to `backend/app/fixtures/more_campuses.json`.
- Splitting rent assumes equal shares. Nothing checks how many people a lease allows.
- Search links to other sites can break or show nothing for a small town. We don't check them.
- In live mode each new campus costs one of about 40 RentCast requests a month, so only so many campuses fit.

## Troubleshooting

- **"We couldn't reach the CampusNest server":** the backend isn't running on port 8000, or the
  page's address isn't in `FRONTEND_ORIGIN`. `localhost` and `127.0.0.1` count as different.
- **"Address already in use":** the backend is already running in another terminal.
- **Port 5173 is in use:** stop the other process. The port is fixed because the backend only
  allows that address.
- **Gray map:** the background couldn't load from OpenStreetMap. Markers still work.
- **"Too many searches":** wait a minute, or raise `RATE_LIMIT_PER_MINUTE`.

## Credits and license

Most campus names, addresses and coordinates are from the U.S. Department of Education's
[IPEDS](https://nces.ed.gov/ipeds/) 2024 directory. Other campus coordinates, demo neighborhood centers and map © OpenStreetMap contributors,
[ODbL](https://www.openstreetmap.org/copyright). Commute times, when on, from
[Transitous and its sources](https://transitous.org/sources/). Maps by [Leaflet](https://leafletjs.com).

Campus and neighborhood photos are by Rick Berk, Boss Tweed, Edward Orde, Daderot, ajay_suresh, Kenneth C. Zirkel,
bormang2 and WikileaksIntern. Each keeps its own Creative Commons license, listed with its source in
[campuses.ts](frontend/src/lib/campuses.ts) and on the site’s [photo credits](https://campusnest-demo.onrender.com/credits) page.
CampusNest isn’t affiliated with these universities.

The code is under the [MIT license](LICENSE). The photos are not. Listings from RentCast or an import are not, and none are in this
repository. To report a security problem, see [SECURITY.md](SECURITY.md).
