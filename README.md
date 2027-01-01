# Sumo Party — Real-Time Multiplayer Sumo Wrestling Game

Sumo Party is a real-time multiplayer cartoon sumo wrestling party game with synchronized mobile/desktop arenas, 60 Hz server-authoritative physics, custom Japanese dojo soundtracks & 6-bus audio mixing, user accounts, friends, live presence, game invitations, and in-match chat with floating emojis.

This repository is structured for **split free-tier cloud deployment**:
- **Frontend (`frontend/`)** → Deployed statically on **Vercel** (`HTML/CSS/JS + PWA`)
- **Backend (`backend/`)** → Deployed on **Render** (`Node.js + Express + WebSockets (ws) + MongoDB Atlas`)

---

## Key Features

- **Multiplayer & Arena:** 2–6 players (`Free-For-All` or `Teams`), 60 Hz server-authoritative physics ([`sumo-physics.js`](backend/services/sumo-physics.js)) with client-side prediction & interpolation ([`net-sync.js`](frontend/public/shared/net-sync.js)), interactive lobby slot selection, host play toggle, Spectator mode, join-request approvals, kicks, rematches, and offline **vs AI** mode.
- **Tactile Japanese Dojo UI & PWA:** Responsive portrait/landscape layouts across mobile, tablet, and desktop ([`host.html`](frontend/public/host.html), [`controller.html`](frontend/public/controller.html), [`social.html`](frontend/public/social.html)), fullscreen-capable PWA manifest, and Service Worker ([`sw.js`](frontend/public/sw.js)) with audio caching and HTTP `206 Partial Content` range support.
- **Audio & Notifications:** Single shared WebAudio engine ([`audio-engine.js`](frontend/public/shared/audio-engine.js)) with persistent mobile/desktop autoplay unlock, cross-page music cursor continuity, tab/lock-screen/back-button lifecycle recovery, retry-on-failure asset loading, 6-category mixing, and real-time in-game notifications ([`notifications.js`](frontend/public/shared/notifications.js)).
- **Accounts, Avatars & Social:**
  - Registration and login with password visibility toggles, bcrypt-hashed passwords (min 8 chars) and secret recovery hints, IP rate limiting ([`rateLimit.js`](backend/middleware/rateLimit.js)), and multi-session revocation on password change/reset.
  - 3-step forgot-password recovery flow using 10-minute one-time reset tokens and 5-attempt 15-minute lockouts without leaking whether an account exists.
  - Avatar colour ring (`--avatar-color`) and compressed photo uploads with non-destructive colour previews/saving, confirmed photo removal, friends list, `SUMO-xxxxxx` ID search, room invites, and live lobby/match chat with 1-click floating emojis.

---

## Project Structure

```text
sumo-party/
├── frontend/
│   ├── public/                # Static HTML, CSS, JS, PWA icons, dojo art & audio assets
│   │   ├── host.html          # Home screen, setup, lobby, profile modal & host arena
│   │   ├── controller.html    # Phone/PC controller, slot lobby, spectator & live arena
│   │   ├── social.html        # Login/register/forgot-password, friends, invites & rooms
│   │   ├── sw.js              # Offline shell caching & HTTP Range audio handler
│   │   └── shared/            # Config, loader, audio, sync, chat, physics & auth helpers
│   ├── src/
│   │   ├── build.js           # Builds frontend/dist/ and injects runtime SERVER_URL
│   │   └── dev-server.js      # Local static dev server with clean URL routing
│   ├── index.html             # Synced entry page
│   ├── package.json
│   ├── .env.example
│   └── vercel.json            # Vercel build, clean URL rewrites & headers
├── backend/
│   ├── db/                    # MongoDB Atlas connection, TTL & unique indexes
│   ├── middleware/            # JWT verification/revocation & IP rate limiters
│   ├── routes/                # REST APIs (/api/auth, /api/profile, /api/friends)
│   ├── services/              # Sumo physics, multi-socket presence & invites
│   ├── tests/                 # End-to-end HTTP + WS + MongoDB integration suite
│   ├── server.js              # Express API, 60 Hz sim loop, WS server, CORS & /health
│   ├── package.json
│   ├── .env.example
│   └── render.yaml            # Render Web Service config
├── package.json               # Monorepo scripts (start, build:frontend, test)
├── .gitignore
└── README.md
```

---

## 1. Run Locally

You can run commands from the repository root (`package.json`) or directly inside `backend/` and `frontend/`.

### Backend
1. Install dependencies and create `backend/.env` from `backend/.env.example`:
   ```bash
   cd backend
   npm ci
   ```
   ```env
   MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority
   MONGODB_DB=sumo_party
   JWT_SECRET=replace-with-a-long-random-secret
   PORT=3000
   FRONTEND_URL=http://localhost:5173
   CORS_ORIGIN=http://localhost:5173,http://localhost:3000
   ALLOW_VERCEL_PREVIEWS=false
   ```
2. Start the backend (from root or `backend/`):
   ```bash
   npm start
   ```
3. Verify health at `http://localhost:3000/health` (or `/healthz`).

### Frontend
1. *(Optional)* Copy `frontend/.env.example` to `frontend/.env` if targeting a remote backend; on `localhost`, the frontend defaults to `http://localhost:3000` and `ws://localhost:3000`.
2. Start the frontend dev server from the repository root (or `npm run dev` inside `frontend/`):
   ```bash
   npm run dev:frontend
   ```
   To rebuild `frontend/dist/` after editing static files under `frontend/public/`:
   ```bash
   npm run build:frontend
   ```
3. Open in your browser:
   - Host & Lobby: `http://localhost:5173/`
   - Controller: `http://localhost:5173/controller`
   - Login & Social Dashboard: `http://localhost:5173/social`

> Tip: During local development you can also run only the backend (`npm start`) and open `http://localhost:3000/` directly; the backend serves `frontend/public/` or `frontend/dist/` when present.

---

## 2. Environment Variables Reference

### Backend (`backend/.env` / Render Environment)
| Variable | Description | Example |
|---|---|---|
| `MONGODB_URI` | MongoDB Atlas connection string | `mongodb+srv://...` |
| `MONGODB_DB` | Database name | `sumo_party` |
| `JWT_SECRET` | Secret key for signing JWT auth tokens | *(auto-generated 32+ char string)* |
| `PORT` | Port set automatically by Render (`3000` locally) | `3000` |
| `NODE_ENV` | Runtime mode | `production` |
| `FRONTEND_URL` | Primary Vercel frontend URL allowed by CORS/WS | `https://sumoparty.vercel.app` |
| `CORS_ORIGIN` | Optional comma-separated additional allowed origins | `https://sumoparty.vercel.app` |
| `ALLOW_VERCEL_PREVIEWS` | Allow `https://*.vercel.app` preview deployments (`true`/`false`) | `true` |

### Frontend (`frontend/.env` / Vercel Environment)
| Variable | Description | Example |
|---|---|---|
| `VITE_SERVER_URL` | Deployed Render backend HTTPS URL (no trailing `/`) | `https://sumo-party-backend.onrender.com` |
| `PORT` | Optional port for local `npm run dev` | `5173` |

---

## 3. Deploy Backend on Render (Free Tier)

1. Push your repository to GitHub (`.env` files are excluded via `.gitignore`).
2. In the **Render Dashboard**, click **New + → Web Service** (or **New → Blueprint** using `backend/render.yaml`).
3. Configure:
   - **Root Directory**: `backend`
   - **Environment / Runtime**: `Node`
   - **Build Command**: `npm ci`
   - **Start Command**: `npm start`
   - **Plan**: `Free`
   - **Health Check Path**: `/health`
4. Set Environment Variables (`NODE_ENV=production`, `MONGODB_URI`, `MONGODB_DB=sumo_party`, `JWT_SECRET`, `ALLOW_VERCEL_PREVIEWS=true`). Make sure MongoDB Atlas Network Access allows Render connections (`0.0.0.0/0`).
5. Deploy and verify `https://<your-render-service>.onrender.com/health` returns `{"ok":true,"db":true,...}`.

---

## 4. Deploy Frontend on Vercel (Free Hobby Plan)

1. In the **Vercel Dashboard**, click **Add New… → Project** and import your GitHub repository.
2. Configure Project Settings:
   - **Framework Preset**: `Other`
   - **Root Directory**: `frontend`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
3. Add Environment Variable:
   - `VITE_SERVER_URL` = `https://<your-render-service>.onrender.com` *(exact Render URL without a trailing `/`)*
4. Deploy and copy your Vercel URL (e.g. `https://sumoparty.vercel.app`).

---

## 5. Connect Vercel to Render (CORS & WebSockets)

1. In your **Render Web Service → Environment**, set:
   - `FRONTEND_URL` = `https://sumoparty.vercel.app`
   - `CORS_ORIGIN` = `https://sumoparty.vercel.app`
2. Save Changes on Render so CORS and WebSocket origin checks allow your Vercel deployment.
3. Redeploy on Vercel whenever `VITE_SERVER_URL` changes so `shared/config.js` bundles the updated backend URL.

---

## 6. Verify Multiplayer After Deployment

1. Open your Vercel URL in a browser and confirm the Sumo Party dojo loading screen progresses to `100%` and opens the home screen (or displays a retry prompt if the backend is offline).
2. Open `/social`, register or sign in, and confirm your profile, avatar colour/photo, and friend tools load cleanly from MongoDB via Render.
3. Create a multiplayer room from **Start Game**, share the 4-character code, and join from `/controller` on a phone or second window.
4. Confirm real-time slot switching, synchronized pushes, scoreboard updates, chat & floating emojis, and audio playback across navigation.

---

## Automated Tests

Run the backend integration test suite from the repository root (or inside `backend/`):

```bash
npm test
```

*(Requires a configured `backend/.env` with `MONGODB_URI`.)*
