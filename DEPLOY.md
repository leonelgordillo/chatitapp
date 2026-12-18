# Deploying Chat It

Chat It runs on [Render](https://render.com) as one web service and a Postgres database, with uploads in a [Cloudflare R2](https://developers.cloudflare.com/r2/) bucket. [`render.yaml`](render.yaml) describes the Render side, so most of the setup is filling in a few secrets.

## Why Render and not Vercel

The server is a long-running Node process. Chat, presence, typing indicators and watch parties all ride on Socket.io connections that stay open, and Vercel's functions can't hold those. The web app could go on Vercel on its own, but then it would be on a different site from the API. The session cookie is `SameSite=Lax`, and browsers increasingly block cookies across sites, so sign-in would break or need weaker cookie settings. One service on one domain avoids all of that: the server also serves the built web app.

## What you need

| Resource | What it's for | Cost |
| --- | --- | --- |
| Render web service (`0.5c-512mb`) | The app: API, Socket.io and the web app | $7/month |
| Render Postgres (`0.1c-256mb`) | Accounts, rooms, messages | $6/month |
| Cloudflare R2 bucket | Uploaded images and videos, and the era photos | Free within R2's monthly allowance (10 GB stored at the time of writing); no charge for downloads |
| Domain on Cloudflare DNS | A public address for the bucket (R2 custom domains need the domain on Cloudflare); optionally the app too | About $10/year |
| Anthropic API key (optional) | Era rooms and Claude moderation | Pay per use, capped by the daily budgets below |
| Google OAuth client (optional) | Sign in with Google | Free |

Both Render resources have free plans that are fine for a trial, with caveats: a free web service sleeps after 15 idle minutes (about a minute to wake) and can restart at any time, which ends watch parties in progress; a free database is deleted 30 days after creation and has no backups. Change `plan` to `free` in `render.yaml` to try it that way.

**Claude spending** is capped per UTC day: `AI_DAILY_BUDGET_USD` ($5) for the era characters, of which any one room may use `AI_ROOM_DAILY_BUDGET_USD` ($1), and `MODERATION_DAILY_BUDGET_USD` ($2) for moderation. So at most $7 a day, about $210 a month if every limit were hit every day. Lower them in Render's environment settings if that's more than you want. When the moderation budget runs out, only the word filter runs until midnight UTC.

## 1. Create the R2 bucket

In the Cloudflare dashboard, under **R2**:

1. **Create a bucket**, for example `chatit-media`.
2. In the bucket's **Settings**, under public access, **connect a custom domain** such as `media.example.com`. This is the address browsers load media from. (The `r2.dev` address also works for testing, but Cloudflare rate-limits it and says it isn't meant for production.)
3. Under **Manage API tokens**, create a token with **Object Read & Write** permission, limited to this bucket. Copy the **Access Key ID**, the **Secret Access Key** and the **S3 endpoint** (`https://<account id>.r2.cloudflarestorage.com`). The secret is shown only once.

Uploads go through the server, and pages load media with ordinary `<img>` and `<video>` tags, so the bucket needs no CORS rules.

## 2. Get an Anthropic API key (optional)

Create one at [platform.claude.com/keys/api-keys](https://platform.claude.com/keys/api-keys). Without it the app still runs: era rooms are switched off and moderation uses only the word filter. You can add it later.

## 3. Create the Render services

1. Merge the branch with `render.yaml` into the branch you'll deploy from (usually `master`).
2. In Render, choose **New → Blueprint**, connect the GitHub repository and pick that branch.
3. Render lists the database and the web service from `render.yaml` and asks for the values marked `sync: false`:

   | Variable | Value |
   | --- | --- |
   | `S3_ENDPOINT` | `https://<account id>.r2.cloudflarestorage.com` |
   | `S3_BUCKET` | `chatit-media` |
   | `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | From the R2 token |
   | `S3_PUBLIC_URL` | `https://media.example.com` |
   | `ANTHROPIC_API_KEY` | Your key, or leave it empty |
   | `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | From the Google OAuth client, or leave them empty (see [Sign in with Google](README.md#sign-in-with-google)) |

   Render only asks for these when the Blueprint is first created. To change them later, edit the service's **Environment** settings.
4. Apply. The first build takes a few minutes. Database migrations run when the server starts, and the era photos are copied into the bucket on the first start.

## 4. Check it

- `https://<service>.onrender.com/api/health` should return `{"ok":true}`. Render uses this address to decide whether a deploy is healthy. The service is called `chatit`; Render adds a suffix to the address if that name is taken.
- Register, post an image (it should load from your media domain), and start a watch party.
- If an image upload fails with "We couldn't save that file just now", the R2 settings are wrong: the service logs say why.

## 5. Use your own domain (optional)

Add the domain in the web service's **Custom Domains** settings and create the DNS record Render shows. Render issues the HTTPS certificate. Then set `APP_ORIGIN=https://chat.example.com` in the service's environment. If people will use both addresses, list both, separated by a comma, with the main one first.

With Google sign-in, also add `https://chat.example.com/api/auth/google/callback` to the OAuth client's authorized redirect URIs. Google sends people back to the first address in `APP_ORIGIN`, so a sign-in started on another address fails with "timed out". Point people at the main address.

## What `render.yaml` sets up

- **Build**: `npm ci --include=dev && npm run build`. The build needs dev dependencies (TypeScript, Vite, tsup).
- **Start**: `npm start`, which runs the server in `apps/server`. It serves the API, Socket.io, the web app and the `/uploads/` redirects.
- **Node 22**, from [`.node-version`](.node-version). Without the file, Render would pick its newest default.
- **Health check**: `/api/health` checks that the database answers.
- **The database** accepts connections only from Render's private network. To connect from your own machine, add your IP address to its access list in the dashboard.
- **Automatic deploys** on every push to the branch.
- **Region** `ohio` for both. A region can't be changed after creation, so pick the one nearest your users before you apply.

Render's load balancer sets `X-Forwarded-For`, and the server trusts it automatically on Render (`TRUST_PROXY` defaults to on when the `RENDER` variable is set), so rate limits see each person's own address. `APP_ORIGIN` defaults to the service's `onrender.com` address.

## Limits to know about

- **One instance only.** Who's online, watch parties, and the queues for AI replies and moderation all live in the server's memory. Two instances would each see half the room. `numInstances` is set to 1; don't turn on autoscaling.
- **Deploys and restarts reset watch parties.** During a deploy Render briefly runs the old and new servers side by side, then moves everyone to the new one. Chat reconnects on its own, and messages are safe in the database, but watch parties start over.
- **Migrations run on startup**, while the old server is still running. Write each migration so the previous version of the app still works against the new schema (add columns before using them; drop them in a later release).

## Cloud resources for later

| When | Resource | Why |
| --- | --- | --- |
| Running more than one instance | Render Key Value (Redis-compatible), from $10/month | The Socket.io Redis adapter plus shared presence and watch-party state. Free Key Value is memory-only, so restarts lose its data |
| Email verification and password reset | An email API such as Resend, Postmark or Amazon SES | Free Render services can't send mail over SMTP ports (25, 465, 587), so use the provider's HTTP API |
| Error tracking (optional) | Sentry or similar | Errors are only in Render's logs today |
| Uptime alerts (optional) | Any monitor that polls `/api/health` | Notice outages without opening the dashboard |

## Without R2

To keep uploads on Render instead, attach a persistent disk to the web service and use disk storage:

```yaml
    disk:
      name: uploads
      mountPath: /opt/render/project/src/apps/server/data
      sizeGB: 5
```

and set `UPLOAD_STORAGE=disk` (files go to `apps/server/data/uploads`, the default `UPLOAD_DIR`). A disk costs $0.25 per GB per month. It needs a paid instance, rules out zero-downtime deploys (the site is down for a few seconds on each deploy), and ties the service to one instance for good.
