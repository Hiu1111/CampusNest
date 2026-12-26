# Deployment

**The demo site is live** at <https://campusnest-demo.onrender.com>, last deployed on 2026-12-26 with the steps below. The live-listings
steps come from Render's documentation and have not been tried. Prices can change; check [their pricing](https://render.com/pricing).

| | Demo site | Live site |
|---|---|---|
| Shows | Fictional homes | Real RentCast homes |
| Backend | Free plan | Paid, from about $7 a month, plus $0.25 a month per GB of disk |
| Website | Free | Free |
| Permanent disk | Not needed | **Required** |
| Good to know | Sleeps after 15 minutes without visitors; waking takes about a minute | A few seconds offline on each deploy |

**Never run live listings without a permanent disk.** The request count that keeps RentCast free is saved in a file. On
the free plan that file disappears on every restart, the count returns to zero, and RentCast could start charging
$0.20 a request. With `APP_ENV=production` the backend refuses to start unless `DATABASE_URL` is a full path it can write to. It can't
tell whether that folder is really permanent, so check that yourself.

## Demo site on Render

The demo can't run up a bill for listings, commutes or AI. With `DEMO_ONLY=true` the backend refuses to start if
any of those services is chosen or a RentCast or Anthropic key is present.

**Don't add a payment method to Render.** Without one, Render's documentation says free services pause at the monthly
limits. With one, bandwidth past 5 GB and build time past 500 minutes are charged. Render may ask for a card at sign-up;
its documentation doesn't say. If it does, stop and decide first.

1. Publish the repository on GitHub, and let the CI checks pass.
2. In Render, choose **New > Blueprint** and pick the repository. It reads [render.yaml](../render.yaml).
3. It asks for two addresses. **Don't leave them blank:** the server then refuses to start, and the website looks for a
   server on the visitor's own computer. If that happens, add them under each service's **Environment** and deploy again. Use the ones Render will give the services, such as:
   - `FRONTEND_ORIGIN`: `https://campusnest-demo.onrender.com`, without a slash at the end
   - `VITE_API_BASE_URL`: `https://campusnest-demo-api.onrender.com`
4. If a name was taken, Render picks another address. Correct both values and deploy both services again.
5. In the Blueprint's settings, set **Auto Sync** to **No**. Otherwise any change to `render.yaml` on GitHub deploys itself.
6. Follow [After deploying](#after-deploying).

After that, deploys start only when you press the button. A visitor who wakes a sleeping site sees a note that
starting can take about a minute. To deploy after every tested change, set `autoDeployTrigger` to
`checksPass`.

## Going live

First finish the live section of the [launch checklist](launch-checklist.md). Then, for the backend:

1. Change the plan to a paid one and add this to its section of `render.yaml`:

   ```yaml
       disk:
         name: campusnest-data
         mountPath: /data
         sizeGB: 1
   ```

2. Remove `DEMO_ONLY`. Set `LISTING_MODE=rentcast`, `ROUTING_PROVIDER=transitous`, and in Render's dashboard only, the secrets
   `RENTCAST_API_KEY` and `ROUTING_CONTACT`.
3. **Use one RentCast key in one place.** Your computer and the site each keep their own count, so together they could
   pass 50. Stop using live mode on your computer, or lower `RENTCAST_MONTHLY_LIMIT` so both add up to 50 or
   less, counting requests already made this month.
4. Set `VITE_MAP_TILE_URL` and `VITE_MAP_ATTRIBUTION` to a map host that allows your traffic. OpenStreetMap's own servers
   are for light use.
5. Deploy. If it stops with "can't be written to", the disk belongs to another user than the app's (10001).

## Another host

Anything that runs a container and serves static files works.

```bash
docker build -t campusnest-api backend
```

```bash
docker run -p 8000:8000 -v campusnest-data:/data -e FRONTEND_ORIGIN=https://your-site.example campusnest-api
```

For the website, run `npm ci && npm run build` in `frontend` with `VITE_API_BASE_URL` set, and serve `frontend/dist`. Send
unknown paths to `index.html`, and copy the headers from `render.yaml`. Run one backend process only.

## Visitor addresses

The rate limit counts by visitor address. Behind a proxy, that address comes from the `X-Forwarded-For` header, and
visitors can fake its beginning. `TRUSTED_PROXIES` says how many entries at the end to believe.

`render.yaml` uses 3, measured on Render on 2026-12-26. With 1, the address changed between requests and nobody was limited.
With 4, made-up addresses dodged the limit. With 3, they didn't. Render doesn't document this, so **check again if you
change hosts or the limit stops working:**

- **Too low:** everyone shares one limit. Search over 60 times in a minute from one network. If a phone on mobile
  data is then refused too, raise it by one.
- **Too high:** the limit can be dodged. Send 70 searches in a minute with a different made-up `X-Forwarded-For` each time. If none is
  refused, lower it by one.

## After deploying

- Open the site, search, reload a results page, save a home, and try it on a phone.
- `https://<api>/health` says `"listing_mode":"demo"`, or `rentcast` if live.
- `https://<api>/docs` says Not Found.
- Do the visitor address check above.

To go back, use **Rollback** on Render's deploy list. To stop real listings at once, set `LISTING_MODE=demo`.
