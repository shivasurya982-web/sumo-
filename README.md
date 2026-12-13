# Sumo Party — Real-Time Multiplayer & Social Platform

Real-time multiplayer sumo wrestling party game with synchronized live arenas on every joined phone, individual PUSH controls, user accounts, friends, real-time presence, game invitations, and in-match chat with emojis.

## Local Setup

1. Install dependencies:
   ```bash
   npm ci
   ```
2. Create `.env` from `.env.example` and configure:
   ```env
   MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority
   MONGODB_DB=sumo_party
   JWT_SECRET=<long-random-secret>
   PORT=3000
   ```
3. Start the server:
   ```bash
   npm start
   ```
4. Open:
   - Host Arena: `http://localhost:3000/`
   - Phone Controller & Live Arena: `http://localhost:3000/controller`
   - Social & Friends Dashboard: `http://localhost:3000/social`

## Automated Tests

```bash
npm test
```

## Deploying to Render + MongoDB Atlas

1. **MongoDB Atlas**:
   - Create a free M0 cluster and database user.
   - In **Network Access**, allow Render egress IPs (or `0.0.0.0/0` for dynamic cloud IPs) and use a strong password.
2. **Render**:
   - Push this repository to GitHub (`.env` is gitignored and never committed).
   - Create a new **Web Service** from the GitHub repo (or use `render.yaml` Blueprint).
   - Set environment variables: `MONGODB_URI`, `MONGODB_DB=sumo_party`, `JWT_SECRET`, `NODE_ENV=production`.
   - Render automatically terminates TLS and serves `https://` + `wss://` on `$PORT`, with `/healthz` for health checks.

## Production & Multi-Instance Notes

- **Single-Instance (Render Free / Starter)**: In-memory `rooms`, `presenceService`, and `inviteService` run inside the Node.js process; client WebSockets auto-reconnect on transient drops or server restarts, and MongoDB Atlas persists all accounts, profiles, statistics, friendships, and revoked JWTs.
- **Horizontal Scaling (Multiple Server Instances)**: If scaling to >1 Node.js instance, add a shared **Redis** pub/sub + state store (`ioredis` + Redis keyspace) for `rooms`, `presenceService` socket routing, and `invites` (and enable sticky sessions or Redis pub/sub fan-out), because WebSocket connections are stateful per process.

## Progressive Web App (PWA) Support

Sumo Party includes a web app manifest (`public/manifest.webmanifest`), PNG app icons (`public/icons/`), a service worker (`public/sw.js`), and an **Install App** button (`public/shared/pwa-install.js`) wired into `/` and `/social`:

- **Secure Context Required**: Service workers and app installation require HTTPS in production (provided automatically by Render) or `http://localhost` during local testing. Plain HTTP LAN IPs (e.g. `http://192.168.x.x`) will not enable PWA installation.
- **Caching & Privacy**: Only static public shell assets and offline fallback navigation are cached (`sw.js`). All `/api/*` requests, `/healthz`, `Authorization`-bearing calls, non-`GET` requests, and WebSocket traffic always bypass the cache.
- **Windows (Chrome / Edge)**: Visit your HTTPS URL or `http://localhost:3000`, click **Install App** in the top bar (or the address bar `+` Install icon), and confirm **Install**.
- **Android (Chrome)**: Open the HTTPS URL on Android Chrome, tap **Install App** (or Chrome menu `⋮` → **Install app**), and confirm **Install**.
- **iOS (Safari)**: `beforeinstallprompt` is unsupported on iOS WebKit; tapping **Install App** displays step-by-step **Share → Add to Home Screen** instructions.
