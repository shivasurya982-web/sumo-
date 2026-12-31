# Sumo Party — Real-Time Multiplayer Sumo Wrestling Game

Sumo Party is a real-time multiplayer cartoon sumo wrestling party game with synchronized mobile/desktop arenas, custom audio & Japanese dojo soundtracks, accounts, friends, live presence, game invitations, and in-match chat with floating emojis.

This repository is structured for **split free-tier cloud deployment**:
- **Frontend (`frontend/`)** → Deployed statically on **Vercel** (`HTML/CSS/JS + PWA`)
- **Backend (`backend/`)** → Deployed on **Render** (`Node.js + Express + WebSockets (`ws`) + MongoDB Atlas`)

---

## Project Structure

```text
sumo-party/
├── frontend/
│   ├── public/                # Static HTML, CSS, JS, PWA icons, audio assets
│   │   ├── host.html          # Main lobby, host setup & arena screen
│   │   ├── controller.html    # Phone/PC controller & synchronized live arena
│   │   ├── social.html        # Login, friends, invites & live rooms dashboard
│   │   └── shared/            # Runtime config, loader, audio, chat, auth helpers
│   ├── src/
│   │   ├── build.js           # Builds frontend/dist/ and injects SERVER_URL config
│   │   └── dev-server.js      # Local static dev server with Vercel clean URLs
│   ├── index.html             # Synced entry page
│   ├── package.json
│   ├── .env.example
│   └── vercel.json            # Vercel build, clean URL rewrites & headers
├── backend/
│   ├── db/                    # MongoDB Atlas connection & indexes
│   ├── middleware/            # JWT auth middleware
│   ├── routes/                # REST APIs (/api/auth, /api/profile, /api/friends)
│   ├── services/              # Presence & game invitation services
│   ├── tests/                 # End-to-end HTTP + WS + MongoDB integration suite
│   ├── server.js              # Express API + WebSocket server + CORS + /health
│   ├── package.json
│   ├── .env.example
│   └── render.yaml            # Render Web Service config
├── .gitignore
└── README.md
```

---

## 1. Run Backend Locally

1. Navigate to `backend/` and install dependencies:
   ```bash
   cd backend
   npm ci
   ```
2. Create `backend/.env` from `backend/.env.example`:
   ```env
   MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority
   MONGODB_DB=sumo_party
   JWT_SECRET=replace-with-a-long-random-secret
   PORT=3000
   FRONTEND_URL=http://localhost:5173
   CORS_ORIGIN=http://localhost:5173,http://localhost:3000
   ALLOW_VERCEL_PREVIEWS=false
   ```
3. Start the backend:
   ```bash
   npm start
   ```
4. Verify health:
   - Open `http://localhost:3000/health` (or `/healthz`).

---

## 2. Run Frontend Locally

1. Navigate to `frontend/`:
   ```bash
   cd frontend
   ```
2. (Optional) Copy `frontend/.env.example` to `frontend/.env` if targeting a remote backend; by default on `localhost`, the frontend automatically targets `http://localhost:3000` and `ws://localhost:3000`:
   ```env
   VITE_SERVER_URL=http://localhost:3000
   PORT=5173
   ```
3. Start the local frontend dev server:
   ```bash
   npm run dev
   ```
4. Open in your browser:
   - Host & Lobby: `http://localhost:5173/`
   - Controller: `http://localhost:5173/controller`
   - Social Dashboard: `http://localhost:5173/social`

> Tip: You can still run `backend` alone and access `http://localhost:3000/` during local dev—when `frontend/public` or `frontend/dist` exists alongside `backend/`, the backend serves them cleanly too.

---

## 3. Environment Variables Reference

### Backend (`backend/.env` / Render Environment)
| Variable | Description | Example |
|---|---|---|
| `MONGODB_URI` | MongoDB Atlas connection string | `mongodb+srv://...` |
| `MONGODB_DB` | Database name | `sumo_party` |
| `JWT_SECRET` | Secret key for signing JWT auth tokens | *(auto-generated 32+ char string)* |
| `PORT` | Port set automatically by Render (`3000` locally) | `3000` |
| `NODE_ENV` | Runtime mode | `production` |
| `FRONTEND_URL` | Primary Vercel frontend URL allowed by CORS/WS | `https://sumo-party.vercel.app` |
| `CORS_ORIGIN` | Optional comma-separated additional allowed origins | `https://sumo-party.vercel.app` |
| `ALLOW_VERCEL_PREVIEWS` | Allow `https://*.vercel.app` preview deployments (`true`/`false`) | `true` |

### Frontend (`frontend/.env` / Vercel Environment)
| Variable | Description | Example |
|---|---|---|
| `VITE_SERVER_URL` | Deployed Render backend HTTPS URL (no trailing `/`) | `https://sumo-party-backend.onrender.com` |
| `PORT` | Optional port for local `npm run dev` | `5173` |

---

## 4. Deploy Backend on Render (Free Tier)

1. Push your repository to GitHub (make sure `.env` files remain ignored).
2. In the **Render Dashboard**, click **New + → Web Service** (or **New → Blueprint** using `backend/render.yaml`).
3. Connect your GitHub repository and configure:
   - **Root Directory**: `backend`
   - **Environment / Runtime**: `Node`
   - **Build Command**: `npm ci`
   - **Start Command**: `npm start`
   - **Plan**: `Free`
   - **Health Check Path**: `/health`
4. Add Environment Variables:
   - `NODE_ENV` = `production`
   - `MONGODB_URI` = *(your MongoDB Atlas URI — ensure MongoDB Atlas Network Access allows Render IPs / `0.0.0.0/0`)*
   - `MONGODB_DB` = `sumo_party`
   - `JWT_SECRET` = *(generate a strong random secret)*
   - `ALLOW_VERCEL_PREVIEWS` = `true`
   - *(Leave `FRONTEND_URL` / `CORS_ORIGIN` ready to update with your Vercel URL once Step 5 finishes.)*
5. Click **Create Web Service** and copy your Render URL (e.g. `https://sumo-party-backend.onrender.com`).
6. Confirm `https://sumo-party-backend.onrender.com/health` returns `{"ok":true,"db":true,...}`.

---

## 5. Deploy Frontend on Vercel (Free Hobby Plan)

1. In the **Vercel Dashboard**, click **Add New… → Project** and import your GitHub repository.
2. Configure Project Settings:
   - **Framework Preset**: `Other`
   - **Root Directory**: `frontend`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
3. Add Environment Variable (for Production, Preview & Development as needed):
   - `VITE_SERVER_URL` = `https://sumo-party-backend.onrender.com` *(your exact Render URL without a trailing `/`)*
4. Click **Deploy** and copy your Vercel URL (e.g. `https://sumo-party.vercel.app`).

---

## 6. Connect Vercel to Render (CORS & WebSockets)

1. Return to your **Render Web Service → Environment**.
2. Set:
   - `FRONTEND_URL` = `https://sumo-party.vercel.app` *(exact Vercel production origin)*
   - `CORS_ORIGIN` = `https://sumo-party.vercel.app`
3. Save Changes on Render so the backend restarts with locked production CORS/WebSocket origins.
4. *(If you updated `VITE_SERVER_URL` on Vercel after your first deploy, click **Redeploy** on Vercel so `shared/config.js` bundles the updated URL.)*

---

## 7. Verify Multiplayer After Deployment

1. Open `https://your-app.vercel.app/` in Chrome/Edge on desktop.
   - Verify the **Sumo Party branded loading screen** appears immediately (`"Preparing your arena..."` → `"Connecting to multiplayer server..."` → `"Waking up the game server..."` if Render is waking from free-tier sleep) and dismisses cleanly once the WebSocket connects.
2. Click **Login / Social Dashboard** (`/social`), create an account or sign in, and confirm profile stats load from MongoDB via Render.
3. Click **Start Game → Create Multiplayer Room** to generate a 4-character room code.
4. Open `https://your-app.vercel.app/controller` (or scan the QR code) on your phone or a second browser window and enter the room code.
5. Verify real-time WebSocket synchronization:
   - Joined player appears immediately on the Host lobby.
   - Pushing moves both arenas simultaneously with live scoreboard & audio feedback.
   - In-match chat & floating emojis deliver in real time across devices.
   - Backgrounding/reconnecting restores room state cleanly.

---

## Automated Tests

Run the backend integration test suite (verifies HTTP routes, `/healthz` / `/health`, MongoDB Atlas, auth, friends, invites, chat, and WebSocket multiplayer synchronization):

```bash
cd backend
npm test
```
