# Chat It

Realtime chat rooms where you can talk, share images and video clips, and turn YouTube links into watch parties.

First built in 2019 on the MEAN stack, rebuilt in 2026 as a TypeScript monorepo: a React single-page app, a Fastify + Socket.io server and PostgreSQL. The original code is kept in [`legacy/`](legacy/) for reference.

## Features

- **Rooms**: start a room on any topic; see who's here and who's typing; message history with infinite scroll.
- **Media**: paste, drop or attach PNG, JPEG, GIF and WebP images and WebM/MP4 videos.
- **Watch parties**: pin a YouTube video to a room, or paste YouTube links that play inline (click-to-load, privacy-enhanced embeds).
- **Private rooms**: lock a room with a password; invited friends get in without it.
- **Era rooms**: hang out in 1927, 1956, 1969, 1977, 1985 or 1996 with AI characters of the time, played by Claude (see [AI era rooms](#ai-era-rooms)).
- **Friends**: requests, online status, room invites and live notifications.
- **Profiles**: avatar, password change (signs out other devices), privacy settings.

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
    src/routes/      HTTP endpoints (auth, rooms, social, uploads, eras)
    src/ai/          Era rooms: decade references, characters, prompts, Claude calls, the director
    src/realtime/    Socket.io handlers and presence tracking
    src/services/    Business logic shared by HTTP and sockets
    src/db/          Schema and database connection
    drizzle/         SQL migrations, applied automatically on startup
    test/            Integration tests against an in-memory database
  web/               React 19 + Vite + Tailwind CSS
    src/pages/       Screens (rooms, room, friends, profile, sign in)
    src/components/  Message list, composer, media, navigation
    src/hooks/       Data fetching (TanStack Query) and realtime sync
packages/
  shared/            Types, validation schemas and socket event contracts used by both apps
legacy/              The original 2019 Angular/Express/MongoDB app (not built or run)
```

## Configuration

Every setting is optional in development. Copy [`apps/server/.env.example`](apps/server/.env.example) to `apps/server/.env` to override:

| Variable | Default | Notes |
| --- | --- | --- |
| `DATABASE_URL` | unset (PGlite) | Postgres connection string. **Required in production.** |
| `PGLITE_DIR` | `./data/pglite` | Embedded database location when `DATABASE_URL` is unset |
| `UPLOAD_DIR` | `./data/uploads` | Where uploaded media is stored |
| `APP_ORIGIN` | `http://localhost:5173` | Public URL(s) of the web app, comma-separated. Requests from other origins are refused. |
| `PORT` / `HOST` | `3000` / `127.0.0.1` (`0.0.0.0` in production) | |
| `SESSION_TTL_DAYS` | `30` | Sessions slide: active users stay signed in |
| `MAX_IMAGE_MB` / `MAX_VIDEO_MB` | `10` / `50` | Upload limits |
| `TRUST_PROXY` | `false` | Set to `true` behind a reverse proxy so rate limits see real client IPs |
| `AI_ENABLED` | `true` if `ANTHROPIC_API_KEY` is set | Era rooms and their AI characters. Set to `true` after `ant auth login`. |
| `AI_DAILY_BUDGET_USD` | `5` | Most the AI characters may spend per UTC day, across all rooms |
| `AI_ROOM_DAILY_BUDGET_USD` | `1` | Most they may spend per room per UTC day |

## Deploying

The server is a long-running Node process (WebSockets need one), so it suits a VPS, Fly.io, Railway or Render rather than serverless platforms.

```bash
npm ci
npm run build
NODE_ENV=production DATABASE_URL=postgres://… APP_ORIGIN=https://chat.example.com TRUST_PROXY=true npm start
```

- Serve it over **HTTPS**: in production the session cookie is `Secure`, so it is only sent over HTTPS.
- Migrations run automatically on startup.
- Uploads go to local disk (`UPLOAD_DIR`). Put that on a persistent volume, or move to object storage (see the roadmap).
- Presence (who's online, who's in a room) is kept in memory, so run **one** server instance. Scaling out needs the Socket.io Redis adapter and shared presence.

## AI era rooms

An era room is set in a particular summer of a decade (July 1927, July 1956, late July 1969, 1977, 1985 or 1996) and has two to four AI characters who live there. They're invented types of people from the time, not real people, and they're labelled AI everywhere they appear.

- **When they speak**: a server-side director ([`apps/server/src/ai/director.ts`](apps/server/src/ai/director.ts)) has a character reply when it's @mentioned or addressed by name, when someone asks a question, sometimes when people just chat, and once when the room goes quiet after someone's message. Characters never reply to each other, so they can't talk in a loop. There's one reply per room at a time, with cooldowns and a per-minute cap.
- **The model**: each reply is a streaming call to `claude-opus-5-5` at low effort, shown in the room as it's written and then saved as an ordinary message.
- **Staying in period**: each decade has a reference sheet in [`apps/server/src/ai/eras/`](apps/server/src/ai/eras) covering prices, technology, what hasn't been invented yet, the news, culture and slang. The characters keep the period flavor without its bigotry.
- **Cost**: the rules, the decade sheet and the character sheets are sent first and cached, so later replies in the same era read them at a tenth of the price or less. Expect roughly half a cent to a cent per reply. Every call is recorded in the `ai_usage` table, and the daily budgets above stop the characters when they're reached.
- **Refusals**: requests opt in to the API's server-side fallback (`fallbacks: "default"`), so if the model declines, the API retries on the model it recommends. If every model declines, the half-written reply disappears and the character stays quiet.

### Setting up Claude credentials

On your own machine, the easiest way is to sign in with the Anthropic CLI, which opens the Claude Console in your browser:

1. Install `ant` (see the [CLI quickstart](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart)).
2. Run `ant auth login` in a terminal.
3. Set `AI_ENABLED=true` in `apps/server/.env`, since there's no key variable for the server to see.

Or create an API key at [platform.claude.com/keys/api-keys](https://platform.claude.com/keys/api-keys) and put `ANTHROPIC_API_KEY=…` in `apps/server/.env` (it's git-ignored).

On Render, add `ANTHROPIC_API_KEY` as a secret environment variable. Use an API key there, never the `ant` sign-in token.

## How it works

- **Auth**: username and password, hashed with Argon2id. Sign-in creates a random session token; the browser holds it in an `HttpOnly`, `SameSite=Lax` cookie and the database stores only its SHA-256 hash. No tokens are exposed to JavaScript.
- **Cross-site requests are refused**: state-changing requests and WebSocket connections whose `Origin` is another site (not `APP_ORIGIN` or the server itself) are rejected.
- **Private rooms are enforced by the server**: history, posting and socket joins all check membership or the password.
- **Messages** are validated with the shared zod schemas. The author always comes from the session, never from the payload.
- **YouTube**: only the 11-character video ID is stored, and the embed URL is built from it, so a message can't inject an arbitrary iframe.
- **Uploads**: the file type is detected from its contents (not its name or the browser's claim), only images and videos are accepted (no SVG or HTML), and files get random names and are served with `nosniff`.
- **Rate limits** on sign-in, room passwords, uploads and messages.

## Roadmap

- Room owner tools: edit the topic, delete messages, kick and ban
- Email verification and password reset
- Object storage (S3 or R2) for uploads, with image thumbnails
- Horizontal scaling: Socket.io Redis adapter and shared presence
- Game rooms (rock, paper, scissors) from the original wish list
- Remove `legacy/` once nothing in it is needed
