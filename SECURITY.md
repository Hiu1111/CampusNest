# Security

## Report a problem

Please don't open a public issue. Use **Security > Report a vulnerability** on this repository's GitHub page.
Only the owner sees it.

## Review, 2026-12-25

A review of the code by its author, not an outside audit or a penetration test.

| Risk | Protection |
|---|---|
| Keys leaking | Read by the backend only and hidden in errors and logs. Git ignores `.env` and databases. A check blocks commits that contain keys, contact details or the exact values in `.env` |
| Surprise bills | The demo site refuses to start if an outside service or key is set. For live use, requests are counted before they are sent: 40 a month for RentCast, 100 a day for commutes, 50 a day for AI. Production refuses to start without a full, writable database path |
| Flooding | 60 searches a minute per address, 16 KB per request, 100 connections at once. Faked addresses are ignored |
| Harmful text in listings | React shows text as text, never as HTML. The page's content policy blocks scripts from anywhere else. The AI never gets listing text |
| Harmful links | Only `http` and `https`. The server never opens a listing's link, so it can't be sent to private addresses |
| Other websites using the API | Only the exact site address in `FRONTEND_ORIGIN`; wildcards are refused |
| Import misuse | Works only from the owner's computer in imported mode, never in production |
| Database attacks | Every value is passed separately from the SQL |
| Errors revealing details | Visitors see a plain message. Logs keep the kind of error, not its text |
| Damaged browser storage | Every saved entry is checked before use, and bad ones are dropped |
| Framing by another site | Refused by the site's and the API's headers |
| Known flaws in packages | None found by `pip-audit` and `npm audit` on 2026-12-25. CI checks again on each change |

Fixed during this review: no limit on requests per visitor; no limit on most request sizes; server errors reached
the page as "couldn't reach the server"; a wildcard `FRONTEND_ORIGIN` was accepted; no content policy.

## Privacy

There are no accounts, cookies or tracking. Saved homes and recent searches stay in the browser. The backend doesn't log
search settings, and the supplied Docker image doesn't log visitors' addresses. A hosting company may keep its own logs.

- OpenStreetMap sees a visitor's address and the map area they look at.
- Photos in imported listings load from their own sites.
- With commutes on, Transitous gets home and campus coordinates and the owner's contact, never who searched.
- With AI on, Anthropic gets described searches and the top homes' figures. The page says so first.

## Known gaps

- The rate limit is per process and resets on restart. Many addresses together can get past it; a public site under
  attack would need its host's protection.
- `style-src` allows inline styles, which the map needs.
- Behind a new host, `TRUSTED_PROXIES` must be [checked](docs/deployment.md#visitor-addresses).
