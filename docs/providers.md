# Listing, commute and map sources

| Source | State |
|---|---|
| Demo | Working. 30 fictional rows, always labeled |
| Imported CSV/JSON | Working. For listings the owner is authorized to use |
| RentCast | Working, tested live. Needs a key and `LISTING_MODE=rentcast` |

One source is active at a time (`LISTING_MODE`). If it fails or has no listings, the app says so.
It never falls back to demo data.

## Live provider research, 2026-12-25

| Provider | Access | Cost | Verdict |
|---|---|---|---|
| [RentCast](https://developers.rentcast.io) | Self-serve key | 50 requests/month free, then $0.20 each. Paid: $74/month for 1,000 ([pricing](https://www.rentcast.io/api)) | **Best fit** |
| [Zillow Rentals](https://www.zillowgroup.com/developers/rentals) | Approved partners only, and built for sending listings to Zillow | Not published | Not available to us |
| [Apartments.com](https://api.apartments.com/) | Existing customers, through a representative | Not published | Not available to us |
| [Rentometer](https://www.rentometer.com/api) | Paid Pro subscription | See its site | Rent statistics rather than a search of listings |
| University off-campus sites (Off Campus Partners / CoStar) | No public feed found; terms seen bar commercial use without consent | n/a | Ask the housing office for permission or an export |
| [HUD Fair Market Rents](https://www.huduser.gov/portal/dataset/fmr-api.html) | Free token | Free | Not listings. Could give typical-rent context later |

The RentCast row comes from its own documentation, pricing and terms pages. The others rest mostly
on search summaries, so confirm them before ruling anything in or out.

### RentCast

Read from the [API terms](https://www.rentcast.io/terms-api) and
[endpoint docs](https://developers.rentcast.io/reference/rental-listings-long-term):

- **Permitted use:** storing the data, combining it with other data, and displaying it in public
  apps are allowed. No attribution is required. Using their trademarks in marketing needs consent.
  We must take reasonable steps against scraping of our site. This is a reading, not legal advice.
- **Search:** by latitude, longitude and radius, which suits campuses. One request returns up to
  500 listings.
- **Rate limit:** 20 requests per second per key.
- **Freshness:** `lastSeenDate` can fill our "checked" date.

Rechecked 2026-12-25: only responses with status 200 are billed, and going past 50 is
[charged, not blocked](https://developers.rentcast.io/reference/billing-and-pricing).

How CampusNest stays free:

| Rule | Value |
|---|---|
| Request limit | 40 in any 31 days. Can be lowered; the app won't start with more than 50 |
| What counts | Every attempt, even failed ones RentCast doesn't bill |
| Where | `rentcast.db`, separate from imported listings. If it can't be read, nothing is sent |
| Saved results | 7 days for each campus, about 31 requests a month if all 7 are in use |
| Requests per search | At most 1. No retries and no second page |
| After a failure | No new request for 5 minutes. A refused key waits for a restart |
| At the limit | Saved listings up to 30 days old, with their dates and a warning; otherwise an error |

The key travels only in a header from the backend to RentCast. RentCast receives campus
coordinates, never what a student searched for.

How a record is shown:

- **Search area:** 1 mile around NYU Tandon (any wider and Manhattan fills the 500), 2 around
  Washington Square and Boston, 10 around Storrs, 5 elsewhere.
  RentCast sends the 500 most recently seen homes; the page says when there may be more.
- **Original listing:** RentCast has no such link, and the card says so. It shows the lister's name,
  phone, website and listing number when given.
- **Dates:** when RentCast last saw the listing active, when it was first listed, and when we asked.
- **Unknown:** required fees, utilities, one-time costs, move-in date and photos. RentCast doesn't
  have them. Its HOA fee isn't used because it is normally the owner's cost.
- **Type:** Studio or Entire home. RentCast has no type for rooms or shares. An address ending
  "Rm 4" is shown as a private room.
- **Rent that may be for one room:** some co-living rooms are listed as whole apartments. With 2 or
  more bedrooms and under 120 sq ft per bedroom, the card says the
  rent may be for one room. It says the same for a home of any size with rent under half the median
  studio or 1-bedroom in the same results. These homes are never scored.
- **Bedrooms:** counts above 8 are shown as unknown. They described a whole building.
- **Repeats:** the same street, unit, rent and bedrooms within about a mile is shown once, even when
  RentCast gives two IDs and two town names.
- **Title:** made from the bedrooms, property type and street.
- **Left out:** records without a usable rent, address or last-seen date, and ones that look like
  business space (a "Commercial" unit, or no bedrooms or bathrooms and not an apartment). The page gives the count.

Because required fees are never known, **RentCast homes can't be confirmed fits.** With commute times
on, those that fit on rent and commute get a provisional score. The rest stay under "Might fit,
missing information", cheapest first.

### Live check, 2026-12-25

| Campus | Homes shown | At $1,800 or less | Median rent | Names a contact |
|---|---|---|---|---|
| UConn Storrs | 145 | 88 | $1,750 | 52% |
| UConn Hartford | 499 | 355 | $1,650 | 29% |
| UConn Stamford | 377 | 12 | $3,110 | 73% |
| Northeastern Boston | 500 | 4 | $4,600 | 6% |
| Northeastern Oakland | 486 | 116 | $2,295 | 4% |
| NYU Washington Square | 494 | 1 | $5,750 | 19% |
| NYU Tandon | 492 | 10 | $4,713 | 15% |

"Homes shown" includes homes up to $20,000 a month, the app's highest budget. Hartford, Boston and both NYU
campuses reached RentCast's 500, so more homes exist. All 10 Tandon homes at $1,800 or less look like
single rooms. Only 5 Storrs homes are within 2 miles of campus.

## Links to searches on other sites

"Find more listings" only builds an address and opens it in a new tab. Nothing is fetched, copied or counted as a
result. Terms read 2026-12-26; this is a reading, not legal advice.

| Site | What we do | Why |
|---|---|---|
| [Roomies](https://www.roomies.com) | City search with the student's budget | No rule against links found. The `maximum-rent` filter was seen working, and cities from New York to Storrs opened |
| [Apartments.com](https://www.apartments.com) | City page only, no filters | Its terms allow links to its own pages without added parameters. The page says which budget to set |
| Google | Search for apartments near the campus, with bedrooms and price | Plain search link |
| The school's own site | Google search limited to its web address, for off-campus housing | Housing pages have no shared address pattern, and many need a student login |
| Zillow | **Left out** | Its terms (updated 2025-10-28) allow links only from sites run by real estate or lending professionals |

Roomies gets one person's budget. Apartment searches get the group's. A city page may be empty or missing in a small
town, and any site can change its addresses.

**Address search.** RentCast gives no link to the original listing. For a home with an exact street address and no
link, the details offer a Google search for that address, and say the results may be old or for another unit. Demo homes
never get one, because their addresses don't exist.

## Commute times

| Service | Access | Transit | Verdict |
|---|---|---|---|
| [Transitous](https://transitous.org/api/) | Free, no key | Yes | **In use; off by default in `.env.example`** |
| [openrouteservice](https://openrouteservice.org) | Free key | None found | Walking and driving only |
| [Google Routes](https://developers.google.com/maps/documentation/routes) | Billing account | Yes | Not used: limits saving results and requires a Google map |

### Transitous conditions

From its [usage policy](https://transitous.org/api/) and [FAQ](https://transitous.org/usage-faq/),
read 2026-12-25:

| Condition | CampusNest |
|---|---|
| All of the app's code is public under an OSI-approved license. Light prototype testing first is fine | **Owner has committed to this.** Done: MIT license, public at <https://github.com/Hiu1111/CampusNest> |
| Not commercial: no ads, payments or paid features | Owner confirmed |
| Every request names the app, its version and a contact | Built in; won't start without a contact |
| Get in touch above 720 routing requests in 24 hours | Stops at 100 in any 24 hours and 1,000 in any 31 days |
| Light on resources; no scraping | One request per search, for at most 20 addresses, saved 7 days |
| Visible link to its data sources, and OpenStreetMap credit | Shown under the results whenever its times are used |

It is best-effort and can stop serving any app at any time. It logs IP address, time, web address
(with the coordinates) and contact for up to 2 days.

### Live check, 2026-12-25

One search per travel mode at each campus, budget $4,000, limit 45 minutes. The numbers are homes that
fit on rent and commute, among the 20 addresses each search looks up.

| Campus | Walking | Transit | of which walking is fastest | Driving | Transit coverage |
|---|---|---|---|---|---|
| NYU Tandon | 36 | 39 | 27 | 41 | Good: MTA subway and bus |
| NYU Washington Square | 21 | 30 | 5 | 33 | Good: MTA subway and bus |
| Northeastern Boston | 43 | 33 | 24 | 33 | Good: MBTA subway, tram and bus |
| Northeastern Oakland | 19 | 15 | 2 | 24 | Good: AC Transit and BART |
| UConn Storrs | 3 | 3 | 3 | 75 | **No local buses** |
| UConn Hartford | 45 | 30 | 30 | 30 | **No local buses** |
| UConn Stamford | 33 | 31 | 31 | 27 | **No local buses** |

- **Connecticut:** Transitous has only trains and long-distance coaches there. The page says so, and a
  long or missing transit trip never rules a home out (`local_transit_data` in `campuses.json`).
- **Other states:** Transitous's list of sources has no local transit for AL, AK, ID, MS, NE, ND, OK, SC and SD either,
  so those are marked the same way. Everywhere else is unchecked: a trip over the limit is shown as unknown,
  because a missing bus might be faster.
- **Checked against itself:** for 8 homes in New York, Boston and Oakland, full itineraries used real named
  services. Our figure was 2 to 12 minutes above the quickest itinerary, apparently because it runs until
  9:00, including any wait after arriving. No second routing service was used to confirm the times.
- **Oakland driving** ends at the Richards Road gate (OpenStreetMap), because cars can't reach the
  campus point.

### How estimates are made

- **Transit:** the fastest trip arriving by 9:00 AM campus time next Tuesday, or walking if faster.
  The endpoint is marked experimental and may change. Walks to a stop are limited to 20 minutes. A trip
  that turns out to be all walking is labeled walking.
- **Driving:** no traffic or parking, up to 1 hour. Real drives will often be longer. **Minutes** are rounded up.
- **Which homes:** other filters run first. The 20 most promising addresses are then chosen by cost
  and straight-line distance, weighted like the score. That distance is never shown or used as a commute.
  Homes at one address share a lookup. Repeating a search never looks up more.
- **Failures:** two attempts at most, then no new request for a minute.
- **No route, no coordinates, or a failed service** means "Commute unknown" and no score. If transit
  finds nothing at all, the page says so and offers driving or walking.

## Map

[Leaflet](https://leafletjs.com) with OpenStreetMap's public tiles, credited on the map. Their
[policy](https://operations.osmfoundation.org/policies/tiles/) allows light use and can block heavy
use, so choose another tile host before a public launch (`VITE_MAP_TILE_URL`).

## Request safety for live providers

`backend/app/services/providers/remote.py` is shared by the commute and RentCast adapters, which set
their own stricter limits. It is tested against simulated responses only. These are the defaults:

| Rule | Default |
|---|---|
| Monthly allowance | Set per provider. Counts every attempt over a rolling 31 days, saved in SQLite |
| Cache lifetime | 24 hours, saved in SQLite |
| Request rate | 5 per second |
| Pages per search | 3 |
| Attempts per page | 3, with backoff. Honors `Retry-After` up to 3 seconds |
| Time | 4 seconds per request, 8 seconds per search |

If a later page fails, the earlier pages are kept and the user sees "Some information may be missing".

## Import file format

UTF-8 CSV with a header row, or a JSON list of objects with the same names. Up to 500 listings and
1 MB. Leave a value blank if the source doesn't state it: blank means unknown, 0 means free.

| Column | Required | Value |
|---|---|---|
| `title` | Yes | Up to 200 characters |
| `address_or_area` | Yes | Include the unit when known, such as `12 Oak St, Apt 4, Boston, MA` |
| `housing_type` | Yes | `private_room`, `studio`, `shared_apartment` or `entire_home` |
| `rent_usd` | Yes | Dollars as quoted, such as `1450` or `$1,450.50` |
| `rent_period` | Yes | `week`, `two_weeks`, `month` or `year` |
| `source_url` | Yes | Link to the original listing |
| `source_checked_at` | Yes | `2027-01-15` or `2027-01-15T14:30:00Z`; UTC if no zone |
| `latitude`, `longitude` | These or `campus_id` | Places the listing near every campus within 10 miles |
| `location_precision` | No | `exact` or `area`. Blank means `exact` if the address starts with a street number |
| `campus_id` | This or coordinates | An `id` from `backend/app/fixtures/campuses.json` |
| `rent_scope` | For `shared_apartment` | `per_person` or `whole_unit` |
| `external_id` | Recommended | The source's own ID; lets a later import update the listing |
| `bedrooms`, `bathrooms` | No | Bedrooms covered by the rent |
| `utilities_usd`, `mandatory_monthly_fees_usd` | No | Dollars per month |
| `one_time_fees_usd` | No | Dollars |
| `available_from` | No | `2027-01-15` |
| `listing_status` | No | `listed`, `unavailable` or `unknown` |
| `image_url`, `image_attribution` | No, but both together | `https` photo you may show, and its credit |

## How listings are treated

- **Monthly rent:** spread evenly over a year. $300 a week is 300 × 52 ÷ 12 = $1,300 a month. The
  original amount is always shown too.
- **Duplicates:** the same source and `external_id`, or the same full address, housing type,
  bedrooms and rent. Without a unit number the title must match too. Two IDs from one source are
  always two homes. The most recently checked copy is kept.
- **Re-importing** under the same source name updates listings with newer check dates. Listings
  missing from the new file are kept.
- **Stale:** a warning appears once the check date is over 14 days old.
- **Links** are checked for shape but never fetched by the server. Photos load from their own host
  in the visitor's browser.
- **Import access:** only from this computer and only in imported mode. Requests that arrive
  through a proxy or under another host name are refused.
