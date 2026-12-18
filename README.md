# Chat It

Realtime chat rooms where you can talk, share images and video clips, and turn YouTube links into watch parties.

First built in 2019 on the MEAN stack, rebuilt in 2026 as a TypeScript monorepo: a React single-page app, a Fastify + Socket.io server and PostgreSQL. The original code is kept in [`legacy/`](legacy/) for reference.

## Features

- **Rooms**: start a room on any topic; see who's here and who's typing; message history with infinite scroll.
- **Media**: paste, drop or attach PNG, JPEG, GIF and WebP images and WebM/MP4 videos.
- **Watch parties**: watch a YouTube video together, in sync. YouTube rooms open with one; any other room can start one. The room owner controls playback (or lets everyone), anyone can add to the queue, and a shared YouTube link has a "Watch together" button (see [Watch parties](#watch-parties)).
- **Moderation**: a word filter blocks slurs and masks swearing; Claude checks images before they're posted and reviews messages just after; anyone can report a message; repeat offenders are muted (see [Moderation](#moderation)).
- **Private rooms**: lock a room with a password; invited friends get in without it.
- **Era rooms**: hang out in 1927, 1956, 1969, 1977, 1985 or 1996 with AI characters of the time, played by Claude, who sometimes share period photos and videos (see [AI era rooms](#ai-era-rooms)).
- **Lesson rooms**: era rooms for learning history. The characters talk a topic over, like the Montgomery bus boycott or the Vietnam draft, then a present-day guide explains what happened next (see [Lesson rooms](#lesson-rooms)).
- **Friends**: requests, online status, room invites and live notifications.
- **Accounts**: sign up with a username and password, or with Google (see [Sign in with Google](#sign-in-with-google)).
- **Profiles**: avatar, password change (signs out other devices), connecting or disconnecting Google, privacy settings.

## Quick start

Requires **Node.js 22 or newer**. No database server, Docker or Redis needed for development: the server uses [PGlite](https://pglite.dev), an embedded Postgres, and stores its data in `apps/server/data/`.

```bash
npm install
npm run dev
```

Open <http://localhost:5173>. Vite serves the web app and proxies `/api`, `/uploads` and `/socket.io` to the server on port 3000, so the session cookie works without any CORS setup.

To try two users at once, open a second browser profile or a private window.

## Scripts

Run from the repository root:

| Command | What it does |
| --- | --- |
| `npm run dev` | Server (auto-restarts) and web app (hot reload) together |
| `npm test` | Server tests (API, sockets, uploads, security) and web tests (components, routes) |
| `npm run typecheck` | TypeScript across every package |
| `npm run build` | Production build: `apps/web/dist` and `apps/server/dist` |
| `npm start` | Runs the production server, which also serves the built web app |
| `npm run db:generate` | Generates a SQL migration after editing `apps/server/src/db/schema.ts` |

## Project layout

```
apps/
  server/            Fastify API, Socket.io, Drizzle ORM
    src/routes/      HTTP endpoints (auth, rooms, messages, social, uploads, eras)
    src/ai/          Era rooms: decade references, characters, photos, prompts, Claude calls, the director
    src/moderation/  Word filter, Claude text and image checks, reports, strikes and mutes
    src/realtime/    Socket.io handlers, presence tracking and watch parties
    src/services/    Business logic shared by HTTP and sockets
    src/db/          Schema and database connection
    drizzle/         SQL migrations, applied automatically on startup
    assets/          Public-domain period photos the era characters can share
    test/            Integration tests against an in-memory database
  web/               React 19 + Vite + Tailwind CSS
    src/pages/       Screens (rooms, room, friends, profile, sign in)
    src/components/  Message list, composer, media, navigation
    src/hooks/       Data fetching (TanStack Query) and realtime sync
packages/
  shared/            Types, validation schemas and socket event contracts used by both apps
legacy/              The original 2019 Angular/Express/MongoDB app (not built or run)
render.yaml          Render Blueprint (see DEPLOY.md)
```

## Configuration

Every setting is optional in development. Copy [`apps/server/.env.example`](apps/server/.env.example) to `apps/server/.env` to override:

| Variable | Default | Notes |
| --- | --- | --- |
| `DATABASE_URL` | unset (PGlite) | Postgres connection string. **Required in production.** |
| `PGLITE_DIR` | `./data/pglite` | Embedded database location when `DATABASE_URL` is unset |
| `UPLOAD_STORAGE` | `disk` | `disk` keeps uploads in `UPLOAD_DIR`; `s3` puts them in an S3-compatible bucket such as Cloudflare R2 |
| `UPLOAD_DIR` | `./data/uploads` | Where uploaded media is stored when `UPLOAD_STORAGE=disk` |
| `S3_ENDPOINT` / `S3_BUCKET` | | The bucket's S3 API endpoint (for R2, `https://<account id>.r2.cloudflarestorage.com`) and name. Required when `UPLOAD_STORAGE=s3` |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | | Credentials with read and write access to the bucket |
| `S3_PUBLIC_URL` | | The bucket's public address. `/uploads/…` redirects there, and pages may load media from it |
| `S3_REGION` | `auto` | `auto` suits R2; use the bucket's region elsewhere |
| `APP_ORIGIN` | `http://localhost:5173` (on Render, the service's own URL) | Public URL(s) of the web app, comma-separated. Requests from other origins are refused. |
| `PORT` / `HOST` | `3000` / `127.0.0.1` (`0.0.0.0` in production) | |
| `SESSION_TTL_DAYS` | `30` | Sessions slide: active users stay signed in |
| `MAX_IMAGE_MB` / `MAX_VIDEO_MB` | `10` / `50` | Upload limits |
| `TRUST_PROXY` | `false` (`true` on Render) | Set to `true` behind a reverse proxy so rate limits see real client IPs |
| `AI_ENABLED` | `true` if `ANTHROPIC_API_KEY` is set | Era rooms and their AI characters. Set to `true` after `ant auth login`. |
| `AI_DAILY_BUDGET_USD` | `5` | Most the AI characters may spend per UTC day, across all rooms |
| `AI_ROOM_DAILY_BUDGET_USD` | `1` | Most they may spend per room per UTC day |
| `MODERATION_AI` | same as `AI_ENABLED` | Claude checks images and reviews messages. The word filter always runs. |
| `MODERATION_DAILY_BUDGET_USD` | `2` | Most moderation checks may spend per UTC day; after that only the word filter runs |
| `ERA_PHOTO_DIR` | `./assets/era-photos` | The period photos characters share (copied into upload storage at startup) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | unset | Turn on "Continue with Google" (see [Sign in with Google](#sign-in-with-google)) |
| `GOOGLE_REDIRECT_URI` | `<first APP_ORIGIN>/api/auth/google/callback` | Must be listed on the Google OAuth client exactly |

## Deploying

**See [DEPLOY.md](DEPLOY.md)** for deploying to Render with [`render.yaml`](render.yaml): one web service, Render Postgres and a Cloudflare R2 bucket for uploads, plus what each costs and the cloud resources later features will need.

The server is a long-running Node process (WebSockets need one), so it suits Render, a VPS, Fly.io or Railway rather than serverless platforms such as Vercel. Anywhere else:

```bash
npm ci
npm run build
NODE_ENV=production DATABASE_URL=postgres://… APP_ORIGIN=https://chat.example.com TRUST_PROXY=true npm start
```

- Serve it over **HTTPS**: in production the session cookie is `Secure`, so it is only sent over HTTPS.
- Migrations run automatically on startup.
- `GET /api/health` returns `{"ok":true}` when the server is up and the database answers.
- Uploads go to local disk (`UPLOAD_DIR`) unless `UPLOAD_STORAGE=s3`. On disk, put that folder on a persistent volume.
- Presence (who's online, who's in a room) is kept in memory, so run **one** server instance. Scaling out needs the Socket.io Redis adapter and shared presence.

## AI era rooms

An era room is set in a particular summer of a decade (July 1927, July 1956, late July 1969, 1977, 1985 or 1996) and has two to four AI characters who live there, picked from the decade's five. They're invented types of people from the time, not real people, and they're labelled AI everywhere they appear. Each decade's cast includes someone living through the hard side of the time: a laundry worker from the Mississippi Delta whose family is in the 1927 flood camps, a domestic worker walking in the Montgomery bus boycott, a draftee just back from Vietnam, a b-boy in the burned-out South Bronx, a laid-off steelworker, and an AIDS hotline volunteer starting the new drug combinations of 1996.

- **When they speak**: a server-side director ([`apps/server/src/ai/director.ts`](apps/server/src/ai/director.ts)) has a character reply when it's @mentioned or addressed by name, when someone asks a question, sometimes when people just chat, and once when the room goes quiet after someone's message. Characters never reply to each other, so they can't talk in a loop. There's one reply per room at a time, with cooldowns and a per-minute cap.
- **The model**: each reply is a streaming call to `claude-opus-5-5` at low effort, shown in the room as it's written and then saved as an ordinary message.
- **Staying in period**: each decade has a reference sheet in [`apps/server/src/ai/eras/`](apps/server/src/ai/eras) covering prices, technology, what hasn't been invented yet, the news, culture and slang. The characters keep the period flavor without its bigotry.
- **Cost**: the rules, the decade sheet and the character sheets are sent first and cached, so later replies in the same era read them at a tenth of the price or less. Expect roughly half a cent to a cent per reply. Every call is recorded in the `ai_usage` table, and the daily budgets above stop the characters when they're reached.
- **Refusals**: requests opt in to the API's server-side fallback (`fallbacks: "default"`), so if the model declines, the API retries on the model it recommends. If every model declines, the half-written reply disappears and the character stays quiet.
- **Period photos**: each decade has 10 to 15 public-domain photos (74 in all), from history (Lindbergh's welcome home, Rosa Parks at the Montgomery courthouse, the March on Washington, the Space Shuttle Enterprise, Mount St. Helens, the Hubble repair) to everyday life (Charleston lessons, a sock hop, a roller rink, a hydrant on a hot day, breakdancers, a bookstore). They're listed with credits in [`apps/server/src/ai/eras/photos.ts`](apps/server/src/ai/eras/photos.ts). Now and then a character shares one with its message, and never one already shared in the room. The photos are from Wikimedia Commons, resized, with their metadata stripped, and none is dated after its room's year.
- **Period videos**: each decade has 8 to 12 YouTube videos from the time (newsreels, TV news, ads, performances, trailers), listed in [`apps/server/src/ai/eras/videos.ts`](apps/server/src/ai/eras/videos.ts). The upload date doesn't matter; what's on screen is from no later than the room's date. A character can share one as a YouTube message, which the room can play together in a watch party.

## Lesson rooms

A lesson room is an era room for learning what life was really like then, the hard parts as well as the good times. To make one, tick **Lesson room** when you create an era room.

- **Guided rounds**: anyone in the room picks one of the decade's topics (five each, like the 1927 flood, the bus boycott, the Moon landing, the blackout, the mills closing or the Internet) or types in their own. The guide introduces it, the characters talk it over for 12 messages, taking turns, and then the guide wraps up with what happened next and why it mattered. People can jump in at any point, and their questions get answered first. The room's owner, or whoever started the round, can stop it.
- **The guide**: `@Guide` is a present-day AI guide, and the only voice in the room that knows the future. It welcomes people, introduces and wraps up rounds, and answers questions about the history. The characters never see its messages, so they stay in their own year. The topic notes in [`apps/server/src/ai/eras/topics.ts`](apps/server/src/ai/eras/topics.ts) give the characters what people knew then, and only the guide what happened next. The guide uses medium effort, since facts need more care than chat.
- **Frank but not graphic**: lesson rooms are for ages 13 and up (sign-up asks everyone to confirm they're 13 or older). The characters talk honestly about segregation, war, poverty and disease as they live them, without slurs or graphic detail, and the guide says what historians conclude and where they still disagree.
- **Cost**: a round is 13 calls, the 12 character messages and the guide's wrap-up (its welcome and introductions are fixed text), so roughly 10 to 20 cents, and questions cost about as much as any other reply. That's five or more rounds a day under the default room budget (`AI_ROOM_DAILY_BUDGET_USD`, $1); for a class, raise it and `AI_DAILY_BUDGET_USD`. If the budget runs out mid-round, the guide says so and the round stops. A round also stops when everyone leaves.

### Setting up Claude credentials

On your own machine, the easiest way is to sign in with the Anthropic CLI, which opens the Claude Console in your browser:

1. Install `ant` (see the [CLI quickstart](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart)).
2. Run `ant auth login` in a terminal.
3. Set `AI_ENABLED=true` in `apps/server/.env`, since there's no key variable for the server to see.

Or create an API key at [platform.claude.com/keys/api-keys](https://platform.claude.com/keys/api-keys) and put `ANTHROPIC_API_KEY=…` in `apps/server/.env` (it's git-ignored).

On Render, add `ANTHROPIC_API_KEY` as a secret environment variable. Use an API key there, never the `ant` sign-in token.

## Moderation

Three layers, in [`apps/server/src/moderation/`](apps/server/src/moderation):

1. **Word filter** (free, always on): messages with slurs are refused; vulgar words are masked (`f***`); usernames and room topics with slurs are refused. It sees through leetspeak, repeated letters, spacing, accents and look-alike letters, and matches whole words so "Scunthorpe" and "assassin" are fine. The lists are in `wordlist.ts`, ROT13-encoded so the file isn't a wall of slurs.
2. **Claude** (when `MODERATION_AI` is on): every image is checked before it's stored (animated GIFs by three frames), and text messages are reviewed in small batches a couple of seconds after they're posted, with a few earlier lines for context. Clear violations (hate, harassment, sexual content, threats, encouraging self-harm, scams) are removed for everyone, and the author is told why. It uses `claude-opus-5-5` at low effort with structured output and the same refusal fallback as era rooms. Budget: about half a cent per image and about a cent per batch of messages, capped by `MODERATION_DAILY_BUDGET_USD`. When the budget runs out, images and messages go through with the word filter only.
3. **People**: anyone can report a message (it's reviewed straight away, and three separate reports remove it), authors can delete their own messages, and room owners can delete any message in their room.

Blocked and removed messages count as strikes. Three strikes in 24 hours mutes the user for 15 minutes, doubling with each further strike, up to a day. Everything is logged in the `moderation_events` table. Videos aren't checked automatically (only reports catch them), and nothing reviews messages when Claude isn't set up beyond the word filter.

## Watch parties

The server keeps each room's player state (video, playing or paused, position at a server timestamp, queue) in memory, in [`apps/server/src/realtime/watch.ts`](apps/server/src/realtime/watch.ts). Every player follows it: clients measure their clock offset from the server, work out where the video should be, and correct any drift over 1.5 seconds. The player in [`apps/web/src/components/WatchParty.tsx`](apps/web/src/components/WatchParty.tsx) wraps YouTube's IFrame API with YouTube's own controls hidden and draws its own: play/pause, seek, volume, resync, full screen and the queue. Browsers only play sound after a click, so viewers join with one.

- The room owner controls playback, and can let everyone control it. Anyone can control while the owner isn't in the room, so nobody's stuck.
- Anyone can add videos to the queue and remove their own; when a video ends, the next one starts.
- When the last person leaves, the video pauses where it was.
- State lives in server memory, so a restart resets watch parties (YouTube rooms come back with their video cued up).

## Sign in with Google

With a Google OAuth client configured, the sign-in and sign-up pages offer **Continue with Google**.

- **New people** go to Google, then pick a username and confirm they're 13 or older before their account is made. Their Google email becomes the account's email.
- **Returning people** are signed straight in.
- **Existing accounts** connect Google in their profile settings. If someone tries Google with an email that an existing account already uses, they're asked to sign in with their password and connect Google from settings. Accounts aren't joined automatically: Chat It doesn't verify email addresses, so whoever made that account might not own the address.
- **Google-only accounts** have no password. They can add one in settings, and must before they can disconnect Google.

### Setting it up

In the [Google Cloud console](https://console.cloud.google.com/):

1. **Create a project**, for example "Chat It".
2. Open **Google Auth Platform** and click **Get started**. Enter the app name and a support email, choose **External** as the audience, and add a contact email.
3. Under **Clients**, choose **Create client**, with **Web application** as the type. Under **Authorized redirect URIs**, add:
   - `http://localhost:5173/api/auth/google/callback` for development
   - `https://<your service>.onrender.com/api/auth/google/callback` for Render (and the same path on your own domain, if you add one)

   Copy the **client ID** and **client secret**. Google may show the secret only once, so save it now.
4. Put them in `apps/server/.env` (or Render's environment) as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and restart the server.
5. Under **Audience**, the app starts in **Testing**: only the Google accounts added as **test users** can sign in. When you're ready for everyone, click **Publish app**. Chat It only asks for the basic `openid`, `email` and `profile` scopes, so Google doesn't need to review it. To show Chat It's name and logo on Google's sign-in screen, submit the app for brand verification; that needs a home page and privacy policy on a domain you own.

The redirect URI is the first `APP_ORIGIN` plus `/api/auth/google/callback`. In development, Vite passes `/api` on to the server, so the browser stays on one address.

## How it works

- **Auth**: username and password, hashed with Argon2id, or Google (OpenID Connect with PKCE, a state value tied to the browser by a cookie, and a nonce; the code is exchanged with Google from the server, so the client secret never reaches the browser). Sign-up asks people to confirm they're 13 or older. Sign-in creates a random session token; the browser holds it in an `HttpOnly`, `SameSite=Lax` cookie and the database stores only its SHA-256 hash. No tokens are exposed to JavaScript.
- **Cross-site requests are refused**: state-changing requests and WebSocket connections whose `Origin` is another site (not `APP_ORIGIN` or the server itself) are rejected.
- **Private rooms are enforced by the server**: history, posting and socket joins all check membership or the password.
- **Messages** are validated with the shared zod schemas. The author always comes from the session, never from the payload.
- **YouTube**: only the 11-character video ID is stored, and the embed URL is built from it, so a message can't inject an arbitrary iframe.
- **Uploads**: the file type is detected from its contents (not its name or the browser's claim), only images and videos are accepted (no SVG or HTML), and files get random names and are stored with their detected type (and served with `nosniff` from disk).
- **Rate limits** on sign-in, room passwords, uploads and messages.

## Roadmap

- Room owner tools: edit the topic, kick and ban (owners can already delete messages)
- Email verification and password reset
- Image thumbnails
- Horizontal scaling: Socket.io Redis adapter and shared presence
- Game rooms (rock, paper, scissors) from the original wish list
- Remove `legacy/` once nothing in it is needed
