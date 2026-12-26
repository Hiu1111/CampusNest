# Launch checklist

Ticked items were done and checked by 2026-12-26. The rest need the owner.

## Ready

- [x] Search, map, compare, saved homes and recent searches work on desktop and phone sizes
- [x] All automated tests pass without outside services
- [x] No known accessibility problems found by axe on the main pages; search works by keyboard alone
- [x] Security review, rate limits, size limits and safe errors
- [x] MIT license, README, architecture, deployment guide
- [x] CI and deployment files written
- [x] Local Git repository checked: no keys, `.env`, contact details or databases

## Publishing the code

- [ ] Read the files once as a stranger would. `CampusNest_Build_Plan.md` and `PROGRESS.md` are public
- [ ] Decide the name in `LICENSE`. It says "CampusNest contributors"
- [x] Create the public GitHub repository and push
- [x] Confirm every CI check passes, including the Docker image build
- [x] Secret scanning and push protection are on
- [x] Private vulnerability reporting is on

## Before a demo site

- [x] Demo rehearsed with its exact settings: no outside connections, and it refuses API keys
- [x] Create a Render account and agree to its terms. Don't add a payment method
- [x] Deploy using the [guide](deployment.md), then do its "After deploying" checks
- [x] Turn Auto Sync off in the Blueprint's settings
- [x] Check the visitor address setting. It had to change from 1 to 3

## Before redeploying the demo

- [ ] Deploy both services together: the new website needs the new API, and the other way round
- [ ] Try the conversation, a campus outside the seven, and "Find more listings" on the public site
- [ ] Watch the free server's memory and start-up time. It now loads about 4,000 campuses

## Before showing real listings to anyone else

- [x] Code is public, as Transitous requires
- [ ] Read [RentCast's API terms](https://www.rentcast.io/terms-api) yourself and confirm they fit the pilot
- [ ] Paid hosting with a permanent disk, approved by the owner
- [ ] One RentCast key used in one place, with the monthly limit set to match
- [ ] A map host suited to the traffic
- [ ] Spot-check at least 10 listings by hand: address, rent, and whether it's really available
- [ ] Try it on a real iPhone and Android phone, in Safari and Firefox, and with a screen reader

RentCast allows about 40 requests a month here. One campus costs a request each week it is
used, so that covers about 9 campuses kept fresh, or 40 searched once. With every U.S. campus on offer, more students can
use it up. Decide which campuses a pilot covers.
Commutes allow 100 searches a day that need new times.

## Pilot

- [ ] Set up a short feedback form and put its address in `VITE_FEEDBACK_URL`
- [ ] Invite 5 to 10 students who want to take part. Tell them what the feedback is for and that it's optional
- [ ] Follow the [pilot guide](pilot.md) and record real numbers only

## Optional AI

- [ ] Try real answers with your own Anthropic sign-in or key before turning it on for anyone. It has never run live
