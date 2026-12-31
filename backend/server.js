require('dotenv').config();
const express = require('express');
const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const { connectMongo, isDbReady, waitForDbReady, getDbStatus, usersCol, toObjectId, publicUserProfile } = require('./db/mongo');
const { verifyAuthToken, requireAuth } = require('./middleware/auth');
const PresenceService = require('./services/presence');
const InviteService = require('./services/invites');
const SumoPhysics = require('./services/sumo-physics');
const createAuthRouter = require('./routes/auth');
const createProfileRouter = require('./routes/profile');
const createFriendsRouter = require('./routes/friends');

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// CORS & WebSocket origin validation (supports Vercel production domain + local dev)
const DEFAULT_PROD_ORIGINS = [
  'https://sumoparty.vercel.app',
  'https://sumo-party.vercel.app'
];

function parseAllowedOrigins() {
  const raw = [
    process.env.CORS_ORIGIN || '',
    process.env.FRONTEND_URL || '',
    process.env.ALLOWED_ORIGINS || ''
  ]
    .filter(Boolean)
    .join(',');
  return raw
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

function isOriginAllowed(origin) {
  if (!origin) return true;
  const clean = String(origin).trim().replace(/\/+$/, '');
  const allowed = parseAllowedOrigins();
  if (allowed.includes('*') || allowed.includes(clean) || DEFAULT_PROD_ORIGINS.includes(clean)) return true;

  if (process.env.ALLOW_VERCEL_PREVIEWS === 'true' && /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(clean)) {
    return true;
  }

  // Allow localhost/127.0.0.1 automatically in development or when no explicit origin lock is configured yet
  if (process.env.NODE_ENV !== 'production' || allowed.length === 0) {
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)) return true;
    // Allow Vercel domain when CORS env is not yet locked during initial setup
    if (allowed.length === 0 && /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(clean)) return true;
  }
  return false;
}

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && isOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  }
  if (req.method === 'OPTIONS') {
    return origin && !isOriginAllowed(origin) ? res.status(403).end() : res.status(204).end();
  }
  return next();
});

function resolveStaticDir() {
  const candidates = [
    path.join(__dirname, 'public'),
    path.join(__dirname, '..', 'frontend', 'dist'),
    path.join(__dirname, '..', 'frontend', 'public')
  ];
  return candidates.find((dir) => fs.existsSync(dir)) || null;
}
const STATIC_DIR = resolveStaticDir();

if (STATIC_DIR) {
  // Ensure service worker updates and manifest MIME type are served properly when co-hosted locally
  app.get('/sw.js', (req, res) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.join(STATIC_DIR, 'sw.js'));
  });
  app.get('/manifest.webmanifest', (req, res) => {
    res.type('application/manifest+json');
    res.sendFile(path.join(STATIC_DIR, 'manifest.webmanifest'));
  });
  app.use(express.static(STATIC_DIR, {
    setHeaders(res, filePath) {
      if (/[\\/](assets|icons)[\\/]/.test(filePath)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else if (/\.js$|\.css$/.test(filePath)) {
        res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
      }
    }
  }));
}

const presenceService = new PresenceService();
const inviteService = new InviteService();

// code -> { hostWs, maxPlayers, teamMode, colors, matchConfig, matchStatus, playerNames, playerUserIds, lastGameState, winnerInfo, chatHistory, statsRecordedForMatch, players: Map(index -> ws) }
const rooms = new Map();

// Instant non-blocking health endpoint for Render / frontend wake detection
app.get('/health', (req, res) => {
  const status = getDbStatus();
  res.json({
    ok: true,
    status: status.ready ? 'ok' : 'warming',
    db: status.ready,
    dbConfigured: status.configured,
    dbError: status.ready ? null : (process.env.NODE_ENV === 'production' ? 'Database connecting or unavailable' : status.error),
    rooms: rooms.size,
    uptimeSec: Math.round(process.uptime())
  });
});

// Strict readiness check (waits briefly during initial boot until MongoDB Atlas connects)
app.get('/healthz', async (req, res) => {
  if (!isDbReady()) {
    await waitForDbReady(4500);
  }
  const status = getDbStatus();
  res.json({
    ok: true,
    status: status.ready ? 'ok' : 'degraded',
    db: status.ready,
    dbConfigured: status.configured,
    dbError: status.ready ? null : (process.env.NODE_ENV === 'production' ? 'Database unavailable' : status.error),
    rooms: rooms.size,
    uptimeSec: Math.round(process.uptime())
  });
});

if (STATIC_DIR) {
  app.get('/controller', (req, res) => {
    res.sendFile(path.join(STATIC_DIR, 'controller.html'));
  });

  app.get('/social', (req, res) => {
    res.sendFile(path.join(STATIC_DIR, 'social.html'));
  });

  app.get('/', (req, res) => {
    res.sendFile(path.join(STATIC_DIR, 'host.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.json({
      ok: true,
      service: 'sumo-party-backend',
      health: '/health',
      healthz: '/healthz'
    });
  });
}

app.use('/api/auth', createAuthRouter(presenceService));
app.use('/api/profile', createProfileRouter(presenceService, rooms));
app.use('/api/friends', createFriendsRouter(presenceService));

function buildPublicRoomsList(forUserId) {
  const uid = forUserId ? String(forUserId) : null;
  const list = [];
  for (const [, room] of rooms) {
    if (!room.hostWs || room.hostWs.readyState !== room.hostWs.OPEN) continue;
    const minSlot = room.hostPlaysAsP1 ? 1 : 0;
    let freeSlots = 0;
    for (let i = minSlot; i < room.maxPlayers; i++) {
      if (!room.players.has(i)) freeSlots++;
    }
    const playerCount = room.players.size + (room.hostPlaysAsP1 && !room.players.has(0) ? 1 : 0);
    let myRelation = 'none';
    if (uid) {
      if (room.hostUserId === uid) myRelation = 'host';
      else if (Array.from(room.players.values()).some((pws) => pws && pws.userId === uid)) myRelation = 'joined';
      else if (room.spectators && Array.from(room.spectators).some((sws) => sws && sws.userId === uid)) myRelation = 'spectating';
      else if (room.approvedUsers && room.approvedUsers.has(uid)) myRelation = 'approved';
      else if (room.joinRequests && room.joinRequests.has(uid)) myRelation = 'pending';
    }
    list.push({
      code: room.code,
      hostUserId: room.hostUserId || null,
      hostUsername: room.hostUsername || 'Host',
      hostAvatar: room.hostAvatar || 'sumo-red',
      maxPlayers: room.maxPlayers,
      playerCount,
      freeSlots,
      spectatorCount: room.spectators ? room.spectators.size : 0,
      matchStatus: room.matchStatus,
      teamMode: !!room.teamMode,
      myRelation
    });
  }
  return list;
}

function notifyRoomsDirectory() {
  for (const [, sockSet] of presenceService.userSockets) {
    for (const sock of sockSet) {
      send(sock, { type: 'rooms_updated' });
    }
  }
}

app.get('/api/rooms/my-active', requireAuth, (req, res) => {
  const room = inviteService.findUserActiveRoom(String(req.user._id), rooms);
  if (!room) return res.json({ room: null });
  return res.json({
    room: {
      code: room.code,
      maxPlayers: room.maxPlayers,
      connectedCount: room.players.size,
      spectatorCount: room.spectators ? room.spectators.size : 0,
      matchStatus: room.matchStatus
    }
  });
});

app.get('/api/rooms/active', requireAuth, (req, res) => {
  return res.json({ rooms: buildPublicRoomsList(req.user._id) });
});

app.post('/api/rooms/:code/request-join', requireAuth, (req, res) => {
  const code = String(req.params.code || '').toUpperCase().trim();
  const room = rooms.get(code);
  if (!room || !room.hostWs || room.hostWs.readyState !== room.hostWs.OPEN) {
    return res.status(404).json({ error: 'Room is not active.' });
  }
  const uid = String(req.user._id);
  if (room.hostUserId === uid) {
    return res.status(400).json({ error: 'You are the host of this room.' });
  }
  if (Array.from(room.players.values()).some((pws) => pws && pws.userId === uid)) {
    return res.status(409).json({ error: 'You are already in this room.' });
  }
  if (room.approvedUsers && room.approvedUsers.has(uid)) {
    return res.json({ ok: true, status: 'approved', roomCode: room.code });
  }
  const reqEntry = {
    userId: uid,
    username: req.user.username,
    avatar: req.user.avatar || 'sumo-red',
    avatarImage: req.user.avatarImage || '',
    requestedAt: Date.now()
  };
  room.joinRequests.set(uid, reqEntry);
  send(room.hostWs, {
    type: 'room_join_request_received',
    roomCode: room.code,
    request: reqEntry
  });
  notifyRoomsDirectory();
  return res.status(201).json({ ok: true, status: 'pending', roomCode: room.code });
});

app.get('/api/invites/pending', requireAuth, (req, res) => {
  const invites = inviteService.getPendingForUser(String(req.user._id), rooms);
  res.json({ invites });
});

app.post('/api/invites/send', requireAuth, async (req, res) => {
  const result = await inviteService.createInvite({
    fromUser: req.user,
    toUserId: req.body.toUserId,
    roomCode: req.body.roomCode,
    roomsMap: rooms,
    presenceService
  });
  if (result.error) return res.status(400).json({ error: result.error });
  return res.json(result);
});

app.post('/api/invites/respond', requireAuth, (req, res) => {
  const result = inviteService.respondToInvite({
    inviteId: String(req.body.inviteId || ''),
    userId: String(req.user._id),
    username: req.user.username,
    accept: !!req.body.accept,
    roomsMap: rooms,
    presenceService
  });
  if (result.error) return res.status(400).json({ error: result.error });
  return res.json(result);
});

const server = http.createServer(app);
const wss = new WebSocketServer({
  server,
  perMessageDeflate: false,
  maxPayload: 64 * 1024,
  verifyClient: (info, done) => {
    const origin = (info && info.origin) || (info && info.req && info.req.headers ? info.req.headers.origin : '');
    if (!origin || isOriginAllowed(origin)) return done(true);
    return done(false, 403, 'Forbidden Origin');
  }
});

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I, avoids confusion
function makeRoomCode() {
  let code;
  do {
    code = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function send(ws, obj) {
  if (ws && ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

function broadcastToControllers(room, obj, skipCongested = false) {
  const raw = JSON.stringify(obj);
  for (const [, pws] of room.players) {
    if (!pws || pws.readyState !== pws.OPEN) continue;
    if (skipCongested && pws.bufferedAmount > 4096) {
      if (room.perf) room.perf.congestedSkipped++;
      continue;
    }
    pws.send(raw);
  }
  if (room.spectators) {
    for (const sws of room.spectators) {
      if (!sws || sws.readyState !== sws.OPEN) continue;
      if (skipCongested && sws.bufferedAmount > 4096) {
        if (room.perf) room.perf.congestedSkipped++;
        continue;
      }
      sws.send(raw);
    }
  }
}

function broadcastToRoom(room, obj, skipCongested = false) {
  const raw = JSON.stringify(obj);
  if (room.hostWs && room.hostWs.readyState === room.hostWs.OPEN) {
    if (!(skipCongested && room.hostWs.bufferedAmount > 8192)) {
      room.hostWs.send(raw);
    } else if (room.perf) {
      room.perf.congestedSkipped++;
    }
  }
  for (const [, pws] of room.players) {
    if (!pws || pws.readyState !== pws.OPEN) continue;
    if (skipCongested && pws.bufferedAmount > 8192) {
      if (room.perf) room.perf.congestedSkipped++;
      continue;
    }
    pws.send(raw);
  }
  if (room.spectators) {
    for (const sws of room.spectators) {
      if (!sws || sws.readyState !== sws.OPEN) continue;
      if (skipCongested && sws.bufferedAmount > 8192) {
        if (room.perf) room.perf.congestedSkipped++;
        continue;
      }
      sws.send(raw);
    }
  }
}

// ---------- UNIFIED 60 Hz SERVER-AUTHORITATIVE ROOM SIMULATION SCHEDULER ----------
const SIM_STEP_MS = SumoPhysics.FIXED_STEP_MS;
const SNAPSHOT_EVERY_TICKS = 2; // 30 Hz steady-state snapshots, immediate on critical events
let simLoopTimer = null;
let simLastHrMs = 0;
let simAccumMs = 0;
let simStatsWinStart = Date.now();
let simStatsTicks = 0;
let simStatsSnaps = 0;
let simTickMsAccum = 0;
let simTickMsMax = 0;
const simGlobalPerf = {
  tickHz: 60,
  snapHz: 30,
  avgTickMs: 0,
  maxTickMs: 0,
  activeSimRooms: 0
};

function syncSimRoster(room) {
  if (!room || !room.sim) return;
  room.sim.hostPlaysAsP1 = !!room.hostPlaysAsP1;
  room.sim.hostUsername = room.hostUsername || 'Host';
  room.sim.slot0Controller = room.players.has(0);
  room.sim.playerNames = room.playerNames.slice(0, room.maxPlayers);
  room.sim.colors = room.colors.slice(0, 6);
}

function emitSimSnapshot(room, nowMs, includeMeta, isCritical) {
  const sim = room.sim;
  if (!sim) return;
  const payload = SumoPhysics.buildSnapshot(sim, nowMs, includeMeta);
  simStatsSnaps++;
  if (!room.perf) room.perf = { lungeCount: 0, stateCount: 0, congestedSkipped: 0 };
  room.perf.stateCount++;

  if (sim.matchOver) {
    room.matchStatus = 'finished';
    room.winnerInfo = sim.winner || null;
    recordMatchStats(room, payload);
    notifyRoomsDirectory();
  }

  room.lastGameState = {
    ...payload,
    timeRemaining: typeof payload.timeRemaining === 'number' ? payload.timeRemaining : null,
    teamL: typeof payload.teamL === 'number' ? payload.teamL : null,
    teamR: typeof payload.teamR === 'number' ? payload.teamR : null,
    winner: payload.winner || null,
    playerNames: room.playerNames.slice(0, room.maxPlayers),
    colors: room.colors.slice(0, 6),
    matchConfig: room.matchConfig,
    dust: null,
    callout: null,
    sfx: null
  };

  broadcastToRoom(room, payload, !isCritical);
}

function stepServerSimTick() {
  const tickStartNs = process.hrtime.bigint();
  const nowPerf = performance.now();
  const elapsed = simLastHrMs ? Math.min(80, Math.max(0, nowPerf - simLastHrMs)) : SIM_STEP_MS;
  simLastHrMs = nowPerf;
  simAccumMs += elapsed;

  let activeCount = 0;
  let steppedAny = false;
  let catchup = 0;

  while (simAccumMs >= SIM_STEP_MS && catchup < 3) {
    simAccumMs -= SIM_STEP_MS;
    catchup++;
    steppedAny = true;
    const stepNow = performance.now();
    activeCount = 0;

    for (const [, room] of rooms) {
      if (!room.serverAuth || !room.sim || room.matchStatus !== 'playing') continue;
      activeCount++;
      const sim = room.sim;

      // Drain queued inputs deterministically before stepping physics.
      // Uneven networks deliver pushes bunched together: hold cooldown-early inputs (up to 2 per player)
      // for a later tick instead of discarding them.
      if (room.inputQueue && room.inputQueue.length) {
        const q = room.inputQueue;
        const waiting = [];
        for (let i = 0; i < q.length; i++) {
          const inp = q[i];
          const p = sim.players[inp.index];
          const queued = waiting.filter((w) => w.index === inp.index).length;
          if (p && !p.eliminated && (queued || stepNow - p.lastLunge < SumoPhysics.LUNGE_COOLDOWN_MS)) {
            if (queued < 2) waiting.push(inp);
            continue;
          }
          SumoPhysics.applyLunge(sim, inp.index, stepNow, inp.angle, inp.seq);
        }
        room.inputQueue = waiting;
      }

      SumoPhysics.stepTick(sim, stepNow, SIM_STEP_MS);

      const shouldCritical = !!sim.dirtyCritical || sim.matchOver;
      const shouldRegular = (sim.tick % SNAPSHOT_EVERY_TICKS === 0);
      if (shouldCritical || shouldRegular) {
        const sig = `${sim.matchOver ? 1 : 0}|${sim.timeRemaining ?? ''}|` +
          sim.players.map((p) => `${Math.round(p.x * 10)},${Math.round(p.y * 10)},${Math.round(p.angle * 10)},${p.score},${p.lastAckSeq},${p.eliminated ? 1 : 0},${p.pushUntil > stepNow ? 1 : 0}`).join(';');
        const forceHeartbeat = (Date.now() - (room.lastSnapSentAt || 0)) >= 400;
        if (shouldCritical || sig !== room.lastSimSig || forceHeartbeat) {
          room.lastSimSig = sig;
          room.lastSnapSentAt = Date.now();
          const incMeta = !!sim.dirtyCritical;
          sim.dirtyCritical = false;
          emitSimSnapshot(room, stepNow, incMeta, shouldCritical);
        }
      }
    }
    simStatsTicks++;
  }

  if (steppedAny) {
    const tickDurMs = Number(process.hrtime.bigint() - tickStartNs) / 1e6;
    simTickMsAccum += tickDurMs;
    if (tickDurMs > simTickMsMax) simTickMsMax = tickDurMs;
    simGlobalPerf.activeSimRooms = activeCount;
  }

  const wallNow = Date.now();
  if (wallNow - simStatsWinStart >= 1000) {
    const sec = (wallNow - simStatsWinStart) / 1000;
    simGlobalPerf.tickHz = Math.round(simStatsTicks / sec);
    simGlobalPerf.snapHz = Math.round(simStatsSnaps / sec);
    simGlobalPerf.avgTickMs = simStatsTicks ? Math.round((simTickMsAccum / simStatsTicks) * 100) / 100 : 0;
    simGlobalPerf.maxTickMs = Math.round(simTickMsMax * 100) / 100;
    simGlobalPerf.activeSimRooms = activeCount;
    simStatsWinStart = wallNow;
    simStatsTicks = 0;
    simStatsSnaps = 0;
    simTickMsAccum = 0;
    simTickMsMax = 0;
  }

  // Stop scheduler completely when zero serverAuth matches are actively playing (0% idle CPU)
  if (activeCount === 0 && catchup > 0) {
    let stillAny = false;
    for (const [, r] of rooms) {
      if (r.serverAuth && r.sim && r.matchStatus === 'playing') { stillAny = true; break; }
    }
    if (!stillAny && simLoopTimer) {
      clearInterval(simLoopTimer);
      simLoopTimer = null;
      simLastHrMs = 0;
      simAccumMs = 0;
    }
  }
}

function ensureServerSimLoop() {
  if (simLoopTimer) return;
  simLastHrMs = performance.now();
  simAccumMs = 0;
  simLoopTimer = setInterval(stepServerSimTick, 15);
}

function broadcastRoomPlayers(room) {
  syncSimRoster(room);
  const payload = {
    type: 'room_players_update',
    playerNames: room.playerNames,
    connectedSlots: Array.from(room.players.keys()),
    spectatorCount: room.spectators ? room.spectators.size : 0,
    spectators: room.spectators
      ? Array.from(room.spectators).map((s) => ({
        userId: s.userId || null,
        username: s.username || s.spectatorName || 'Spectator'
      }))
      : []
  };
  broadcastToRoom(room, payload);
}

async function recordMatchStats(room, statePayload) {
  if (!isDbReady() || !room || room.statsRecordedForMatch) return;
  room.statsRecordedForMatch = true;

  const playersArr = Array.isArray(statePayload.players) ? statePayload.players : [];
  if (playersArr.length === 0) return;

  // Determine winners server-side from authoritative state scores
  const winnerIndices = new Set();
  let isTie = false;

  if (room.maxPlayers !== 2 && room.teamMode) {
    let teamL = 0;
    let teamR = 0;
    playersArr.forEach((p) => {
      if (p.i % 2 === 0) teamL += (p.s || 0);
      else teamR += (p.s || 0);
    });
    if (teamL === teamR) {
      isTie = true;
    } else {
      const winMod = teamL > teamR ? 0 : 1;
      playersArr.forEach((p) => {
        if (p.i % 2 === winMod) winnerIndices.add(p.i);
      });
    }
  } else {
    let maxScore = -1;
    let tops = [];
    playersArr.forEach((p) => {
      const sc = p.s || 0;
      if (sc > maxScore) {
        maxScore = sc;
        tops = [p.i];
      } else if (sc === maxScore) {
        tops.push(p.i);
      }
    });
    if (maxScore <= 0 || tops.length > 1) {
      isTie = true;
    } else {
      winnerIndices.add(tops[0]);
    }
  }

  // Credit authenticated controllers + authenticated host (if slot 0 has no controller)
  const slotUsers = new Map(room.playerUserIds);
  if (room.hostWs && room.hostWs.userId && !room.players.has(0) && !slotUsers.has(0)) {
    slotUsers.set(0, room.hostWs.userId);
  }

  const seenUserIds = new Set();
  for (const [slotIdx, uid] of slotUsers) {
    if (!uid || seenUserIds.has(uid)) continue;
    seenUserIds.add(uid);
    const oid = toObjectId(uid);
    if (!oid) continue;

    const inc = { gamesPlayed: 1 };
    if (!isTie) {
      if (winnerIndices.has(slotIdx)) inc.gamesWon = 1;
      else inc.gamesLost = 1;
    }

    usersCol().findOneAndUpdate(
      { _id: oid },
      { $inc: inc },
      { returnDocument: 'after', projection: { passwordHash: 0, email: 0 } }
    ).then((resDoc) => {
      const updated = (resDoc && resDoc.value !== undefined) ? resDoc.value : resDoc;
      if (updated) {
        presenceService.sendToUser(uid, {
          type: 'profile_updated',
          profile: publicUserProfile(updated, presenceService.isOnline(uid))
        });
      }
    }).catch((err) => {
      console.error('[Stats] Failed to update user stats:', err.message);
    });
  }
}

wss.on('connection', (ws) => {
  ws.isAlive = true;
  if (ws._socket && typeof ws._socket.setNoDelay === 'function') {
    try { ws._socket.setNoDelay(true); } catch {}
  }
  ws.on('pong', () => { ws.isAlive = true; });
  ws.role = null;
  ws.roomCode = null;
  ws.playerIndex = null;
  ws.userId = null;
  ws.username = null;
  ws.playerId = null;
  ws.avatar = null;

  function processGameStateSync(msg) {
    if (ws.role !== 'host' || !ws.roomCode) return;
    const room = rooms.get(ws.roomCode);
    if (!room) return;
    if (!room.perf) room.perf = { lungeCount: 0, stateCount: 0, congestedSkipped: 0 };
    room.perf.stateCount++;

    const prevStatus = room.matchStatus;
    const playersList = Array.isArray(msg.players) ? msg.players : [];
    const statePayload = {
      type: 'game_state',
      status: msg.status || room.matchStatus,
      players: playersList
    };
    if (typeof msg.seq === 'number') statePayload.seq = msg.seq;
    if (typeof msg.timeRemaining === 'number') statePayload.timeRemaining = msg.timeRemaining;
    if (typeof msg.teamL === 'number') statePayload.teamL = msg.teamL;
    if (typeof msg.teamR === 'number') statePayload.teamR = msg.teamR;
    if (msg.winner) statePayload.winner = msg.winner;
    if (msg.callout) statePayload.callout = msg.callout;
    if (Array.isArray(msg.dust) && msg.dust.length) statePayload.dust = msg.dust;
    if (Array.isArray(msg.playerNames)) statePayload.playerNames = msg.playerNames;
    if (Array.isArray(msg.colors)) statePayload.colors = msg.colors;
    if (msg.matchConfig) statePayload.matchConfig = msg.matchConfig;

    if (statePayload.status) room.matchStatus = statePayload.status;
    if (statePayload.winner) room.winnerInfo = statePayload.winner;
    else if (statePayload.status === 'playing') {
      room.winnerInfo = null;
      room.statsRecordedForMatch = false;
    }
    if (statePayload.status === 'finished') {
      recordMatchStats(room, statePayload);
    }
    if (statePayload.status !== prevStatus) {
      notifyRoomsDirectory();
    }

    const scoreSig = playersList.map((p) => `${p.i}:${p.s || 0}:${p.elim ? 1 : 0}`).join(',');
    const scoreOrElimChanged = scoreSig !== room.lastScoreSig;
    room.lastScoreSig = scoreSig;

    room.lastGameState = {
      ...statePayload,
      timeRemaining: typeof statePayload.timeRemaining === 'number' ? statePayload.timeRemaining : null,
      teamL: typeof statePayload.teamL === 'number' ? statePayload.teamL : null,
      teamR: typeof statePayload.teamR === 'number' ? statePayload.teamR : null,
      winner: statePayload.winner || null,
      playerNames: statePayload.playerNames || room.playerNames,
      colors: statePayload.colors || room.colors,
      matchConfig: statePayload.matchConfig || room.matchConfig,
      dust: null,
      callout: null
    };

    const isCritical = !!(
      statePayload.winner ||
      statePayload.callout ||
      (statePayload.dust && statePayload.dust.length) ||
      statePayload.matchConfig ||
      statePayload.status === 'finished' ||
      prevStatus !== statePayload.status ||
      scoreOrElimChanged
    );
    broadcastToControllers(room, statePayload, !isCritical);
  }

  ws._msgChain = Promise.resolve();
  ws.on('message', (raw) => {
    let parsed;
    try { parsed = JSON.parse(raw.toString()); } catch { return; }

    // Synchronous zero-Promise-delay fast-path for latency-sensitive gameplay packets
    if (parsed.type === 'lunge') {
      if (!ws.roomCode) return;
      const room = rooms.get(ws.roomCode);
      if (!room) return;
      if (!room.perf) room.perf = { lungeCount: 0, stateCount: 0, congestedSkipped: 0 };

      let targetSlot = null;
      if (ws.role === 'controller' && ws.playerIndex !== null && room.players.get(ws.playerIndex) === ws) {
        targetSlot = ws.playerIndex;
      } else if (ws.role === 'host' && room.hostWs === ws && room.serverAuth) {
        const reqIdx = Number.isInteger(parsed.index) ? parsed.index : (room.hostPlaysAsP1 ? 0 : -1);
        // Host may only control slots not occupied by a connected remote controller
        if (reqIdx >= 0 && reqIdx < room.maxPlayers && !room.players.has(reqIdx)) {
          targetSlot = reqIdx;
        }
      }
      if (targetSlot === null) return;

      room.perf.lungeCount++;
      if (room.serverAuth && room.sim && room.matchStatus === 'playing') {
        const inSeq = Number.isInteger(parsed.seq) ? parsed.seq : 0;
        if (!room.lastInputSeq) room.lastInputSeq = [];
        if (inSeq > 0 && inSeq <= (room.lastInputSeq[targetSlot] || 0)) {
          return; // Deduplicate / reject out-of-order stale input
        }
        if (inSeq > 0) room.lastInputSeq[targetSlot] = inSeq;
        if (!room.inputQueue) room.inputQueue = [];
        if (room.inputQueue.length < 32) {
          room.inputQueue.push({
            index: targetSlot,
            seq: inSeq,
            angle: typeof parsed.a === 'number' && Number.isFinite(parsed.a) ? parsed.a : null
          });
        }
      } else {
        // Legacy host-relay compatibility path
        send(room.hostWs, { type: 'lunge', index: targetSlot });
      }
      return;
    }
    if (parsed.type === 'game_state') {
      const room = ws.roomCode ? rooms.get(ws.roomCode) : null;
      if (room && room.serverAuth && parsed.status === 'playing') return;
      processGameStateSync(parsed);
      return;
    }
    if (parsed.type === 'score_update') {
      if (ws.role !== 'host' || !ws.roomCode) return;
      const room = rooms.get(ws.roomCode);
      if (room && !room.serverAuth) broadcastToControllers(room, { type: 'score_update', scores: parsed.scores });
      return;
    }
    if (parsed.type === 'ping_rtt') {
      const pong = { type: 'pong_rtt', t: parsed.t || Date.now(), st: Date.now() };
      if (parsed.debug) {
        const room = ws.roomCode ? rooms.get(ws.roomCode) : null;
        pong.perf = {
          ...(room && room.perf ? room.perf : { lungeCount: 0, stateCount: 0, congestedSkipped: 0 }),
          tickHz: simGlobalPerf.tickHz,
          snapHz: simGlobalPerf.snapHz,
          avgTickMs: simGlobalPerf.avgTickMs,
          maxTickMs: simGlobalPerf.maxTickMs,
          activeSimRooms: simGlobalPerf.activeSimRooms
        };
      }
      send(ws, pong);
      return;
    }

    ws._msgChain = ws._msgChain
      .then(() => handleWsMessage(ws, parsed))
      .catch((err) => console.error('[WS] Message error:', err));
  });

  async function handleWsMessage(ws, msg) {
    if (!msg) return;

    // ---- AUTHENTICATE WebSocket session (JWT) ----
    if (msg.type === 'authenticate') {
      const token = typeof msg.token === 'string' ? msg.token.trim() : '';
      if (!token) {
        await presenceService.detachSocket(ws);
        send(ws, { type: 'auth_error', message: 'Token missing.' });
        return;
      }
      const verified = await verifyAuthToken(token);
      if (!verified) {
        await presenceService.detachSocket(ws);
        send(ws, { type: 'auth_error', message: 'Invalid or expired token.' });
        return;
      }

      await presenceService.attachSocket(verified.user, ws);

      // Update active room name if this socket is already in a room
      if (ws.roomCode) {
        const room = rooms.get(ws.roomCode);
        if (room) {
          if (ws.role === 'controller' && ws.playerIndex !== null) {
            room.playerNames[ws.playerIndex] = verified.user.username;
            room.playerUserIds.set(ws.playerIndex, String(verified.user._id));
            broadcastRoomPlayers(room);
          } else if (ws.role === 'host' && room.hostPlaysAsP1 && !room.players.has(0) && room.playerNames[0] === 'P1') {
            room.playerNames[0] = verified.user.username;
            broadcastRoomPlayers(room);
          }
        }
      }

      send(ws, {
        type: 'authenticated',
        user: publicUserProfile(verified.user, true),
        pendingInvites: inviteService.getPendingForUser(String(verified.user._id), rooms)
      });
      return;
    }

    // ---- HOST creates a room ----
    if (msg.type === 'create_room') {
      // Close any stale room previously hosted by this socket
      if (ws.role === 'host' && ws.roomCode && rooms.has(ws.roomCode)) {
        const oldRoom = rooms.get(ws.roomCode);
        if (oldRoom && oldRoom.hostWs === ws) {
          broadcastToControllers(oldRoom, { type: 'host_left' });
          rooms.delete(ws.roomCode);
        }
      }
      const code = makeRoomCode();
      const maxPlayers = Math.min(Math.max(parseInt(msg.maxPlayers, 10) || 4, 2), 6);
      const colors = Array.isArray(msg.colors) ? msg.colors.slice(0, 6) : [];
      const defaultNames = Array.from({ length: maxPlayers }, (_, i) => `P${i + 1}`);
      if (ws.username && msg.hostPlaysAsP1) {
        defaultNames[0] = ws.username;
      }
      const room = {
        code,
        hostWs: ws,
        hostUserId: ws.userId || null,
        hostUsername: ws.username || 'Host',
        hostAvatar: ws.avatar || 'sumo-red',
        hostPlaysAsP1: !!msg.hostPlaysAsP1,
        serverAuth: Boolean(msg.serverAuth),
        maxPlayers,
        teamMode: !!msg.teamMode,
        colors,
        matchConfig: {
          maxPlayers,
          teamMode: !!msg.teamMode,
          matchRule: ['rounds', 'time', 'endless'].includes(msg.matchRule) ? msg.matchRule : 'rounds',
          targetWins: parseInt(msg.targetWins, 10) || 5,
          matchDuration: parseInt(msg.matchDuration, 10) || 60
        },
        matchStatus: 'waiting',
        playerNames: defaultNames,
        playerUserIds: new Map(),
        spectators: new Set(),
        joinRequests: new Map(),
        approvedUsers: new Set(),
        lastGameState: null,
        winnerInfo: null,
        chatHistory: [],
        statsRecordedForMatch: false,
        inputQueue: [],
        lastInputSeq: [],
        sim: null,
        players: new Map()
      };
      if (room.serverAuth) {
        const waitSim = SumoPhysics.createSim({
          ...room.matchConfig,
          colors: room.colors,
          playerNames: room.playerNames,
          hostPlaysAsP1: room.hostPlaysAsP1,
          hostUsername: room.hostUsername,
          status: 'waiting'
        });
        room.sim = waitSim;
        room.lastGameState = SumoPhysics.buildSnapshot(waitSim, performance.now(), true);
      }
      rooms.set(code, room);
      ws.role = 'host';
      ws.roomCode = code;
      send(ws, {
        type: 'room_created',
        code,
        maxPlayers: room.maxPlayers,
        hostPlaysAsP1: room.hostPlaysAsP1,
        colors: room.colors,
        matchConfig: room.matchConfig,
        playerNames: room.playerNames
      });
      notifyRoomsDirectory();
      return;
    }

    // ---- HOST rejoins an in-progress serverAuth room after temporary disconnect ----
    if (msg.type === 'rejoin_host') {
      const code = String(msg.code || '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room || !room.serverAuth) {
        send(ws, { type: 'join_error', message: 'Room no longer active.' });
        return;
      }
      if (room.hostWs && room.hostWs !== ws && room.hostWs.readyState === room.hostWs.OPEN) {
        return;
      }
      if (room.hostGraceTimer) {
        clearTimeout(room.hostGraceTimer);
        room.hostGraceTimer = null;
      }
      room.hostWs = ws;
      ws.role = 'host';
      ws.roomCode = code;
      send(ws, {
        type: 'room_created',
        code,
        maxPlayers: room.maxPlayers,
        hostPlaysAsP1: room.hostPlaysAsP1,
        colors: room.colors,
        matchConfig: room.matchConfig,
        playerNames: room.playerNames,
        matchStatus: room.matchStatus,
        lastGameState: room.lastGameState
      });
      broadcastRoomPlayers(room);
      return;
    }

    // ---- HOST explicitly closes their room (e.g., returning to Setup/Home) ----
    if (msg.type === 'close_room') {
      if (ws.role === 'host' && ws.roomCode) {
        const room = rooms.get(ws.roomCode);
        if (room && room.hostWs === ws) {
          if (room.hostGraceTimer) { clearTimeout(room.hostGraceTimer); room.hostGraceTimer = null; }
          broadcastToControllers(room, { type: 'host_left' });
          rooms.delete(ws.roomCode);
          notifyRoomsDirectory();
        }
        ws.roomCode = null;
        ws.role = null;
      }
      return;
    }

    // ---- HOST responds to a room join request ----
    if (msg.type === 'respond_join_request') {
      if (ws.role !== 'host' || !ws.roomCode) return;
      const room = rooms.get(ws.roomCode);
      if (!room) return;
      const targetUid = String(msg.userId || '').trim();
      if (!targetUid) return;
      const reqEntry = room.joinRequests.get(targetUid);
      room.joinRequests.delete(targetUid);
      if (msg.accept) {
        room.approvedUsers.add(targetUid);
        presenceService.sendToUser(targetUid, {
          type: 'room_join_approved',
          roomCode: room.code,
          hostUsername: room.hostUsername || 'Host',
          asSpectator: !inviteService.hasFreePlayerSlot(room)
        });
      } else {
        room.approvedUsers.delete(targetUid);
        presenceService.sendToUser(targetUid, {
          type: 'room_join_rejected',
          roomCode: room.code
        });
      }
      notifyRoomsDirectory();
      return;
    }

    // ---- HOST kicks a player or spectator from the room ----
    if (msg.type === 'kick_player') {
      if (ws.role !== 'host' || !ws.roomCode) return;
      const room = rooms.get(ws.roomCode);
      if (!room) return;

      if (Number.isInteger(msg.index)) {
        const targetWs = room.players.get(msg.index);
        if (!targetWs) return;
        const kickedUid = room.playerUserIds.get(msg.index) || targetWs.userId;
        room.players.delete(msg.index);
        room.playerUserIds.delete(msg.index);
        if (kickedUid) room.approvedUsers.delete(String(kickedUid));
        room.playerNames[msg.index] = `P${msg.index + 1}`;
        targetWs.role = null;
        targetWs.roomCode = null;
        targetWs.playerIndex = null;
        send(targetWs, { type: 'kicked', roomCode: room.code, message: 'You were removed from the room by the host.' });
        send(room.hostWs, { type: 'player_left', index: msg.index });
        broadcastRoomPlayers(room);
        notifyRoomsDirectory();
      } else if (msg.userId) {
        const targetUid = String(msg.userId);
        for (const sws of room.spectators) {
          if (sws.userId === targetUid) {
            room.spectators.delete(sws);
            room.approvedUsers.delete(targetUid);
            sws.role = null;
            sws.roomCode = null;
            send(sws, { type: 'kicked', roomCode: room.code, message: 'You were removed from the room by the host.' });
          }
        }
        broadcastRoomPlayers(room);
        notifyRoomsDirectory();
      }
      return;
    }

    // ---- HOST toggles whether slot 0 (P1) is reserved for Host ----
    if (msg.type === 'set_host_slot') {
      if (ws.role !== 'host' || !ws.roomCode) return;
      const room = rooms.get(ws.roomCode);
      if (!room) return;
      const wantHostP1 = !!msg.enabled;
      if (wantHostP1 && room.players.has(0)) {
        send(ws, { type: 'host_slot_error', message: 'Slot P1 is already taken by a joined controller.' });
        return;
      }
      room.hostPlaysAsP1 = wantHostP1;
      if (!room.players.has(0)) {
        room.playerNames[0] = wantHostP1 ? (ws.username || 'Host (P1)') : 'P1';
      }
      syncSimRoster(room);
      send(ws, { type: 'host_slot_updated', hostPlaysAsP1: room.hostPlaysAsP1, playerNames: room.playerNames });
      broadcastRoomPlayers(room);
      notifyRoomsDirectory();
      return;
    }

    // ---- CONTROLLER or SPECTATOR joins a room ----
    if (msg.type === 'join_room') {
      const code = String(msg.code || '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room) { send(ws, { type: 'join_error', message: 'Room not found. Check the code.' }); return; }

      if (ws.userId && room.joinRequests) {
        room.joinRequests.delete(ws.userId);
      }

      if (ws.role === 'controller' && ws.roomCode === code && ws.playerIndex !== null) {
        // Re-joining client resets its input sequence counter from 1
        if (room.lastInputSeq) room.lastInputSeq[ws.playerIndex] = 0;
        if (room.sim && room.sim.players[ws.playerIndex]) room.sim.players[ws.playerIndex].lastAckSeq = 0;
        const color = room.colors[ws.playerIndex] || '#ef4444';
        send(ws, {
          type: 'joined',
          role: 'controller',
          code,
          index: ws.playerIndex,
          color,
          maxPlayers: room.maxPlayers,
          teamMode: room.teamMode,
          colors: room.colors,
          playerNames: room.playerNames,
          matchConfig: room.matchConfig,
          matchStatus: room.matchStatus,
          lastGameState: room.lastGameState,
          winnerInfo: room.winnerInfo,
          chatHistory: room.chatHistory,
          connectedSlots: Array.from(room.players.keys()),
          spectatorCount: room.spectators ? room.spectators.size : 0
        });
        return;
      }

      if (ws.role === 'spectator' && ws.roomCode === code) {
        send(ws, {
          type: 'joined',
          role: 'spectator',
          code,
          index: -1,
          color: '#94a3b8',
          maxPlayers: room.maxPlayers,
          teamMode: room.teamMode,
          colors: room.colors,
          playerNames: room.playerNames,
          matchConfig: room.matchConfig,
          matchStatus: room.matchStatus,
          lastGameState: room.lastGameState,
          winnerInfo: room.winnerInfo,
          chatHistory: room.chatHistory,
          connectedSlots: Array.from(room.players.keys()),
          spectatorCount: room.spectators ? room.spectators.size : 0
        });
        return;
      }

      let freeIndex = -1;
      if (!msg.asSpectator) {
        const minSlot = room.hostPlaysAsP1 ? 1 : 0;
        const preferred = Number.isInteger(msg.reconnectIndex) ? msg.reconnectIndex : -1;
        if (preferred >= minSlot && preferred < room.maxPlayers && !room.players.has(preferred)) {
          freeIndex = preferred;
        } else {
          for (let i = minSlot; i < room.maxPlayers; i++) {
            if (!room.players.has(i)) { freeIndex = i; break; }
          }
        }
      }

      // If user asked to spectate OR all active player slots (up to 6) are full, join as live Spectator!
      if (freeIndex === -1) {
        if (msg.rejectIfFull) {
          send(ws, { type: 'join_error', message: 'That room is full.' });
          return;
        }
        room.spectators.add(ws);
        ws.role = 'spectator';
        ws.roomCode = code;
        ws.playerIndex = null;
        ws.spectatorName = ws.username || `Spectator`;
        send(ws, {
          type: 'joined',
          role: 'spectator',
          code,
          index: -1,
          color: '#94a3b8',
          maxPlayers: room.maxPlayers,
          teamMode: room.teamMode,
          colors: room.colors,
          playerNames: room.playerNames,
          matchConfig: room.matchConfig,
          matchStatus: room.matchStatus,
          lastGameState: room.lastGameState,
          winnerInfo: room.winnerInfo,
          chatHistory: room.chatHistory,
          connectedSlots: Array.from(room.players.keys()),
          spectatorCount: room.spectators.size
        });
        broadcastRoomPlayers(room);
        notifyRoomsDirectory();
        return;
      }

      room.players.set(freeIndex, ws);
      ws.role = 'controller';
      ws.roomCode = code;
      ws.playerIndex = freeIndex;
      // A (re)joined phone numbers its pushes from 1 again
      if (room.lastInputSeq) room.lastInputSeq[freeIndex] = 0;
      if (room.sim && room.sim.players[freeIndex]) room.sim.players[freeIndex].lastAckSeq = 0;

      if (ws.username) {
        room.playerNames[freeIndex] = ws.username;
        room.playerUserIds.set(freeIndex, ws.userId);
      } else {
        room.playerNames[freeIndex] = `P${freeIndex + 1}`;
        room.playerUserIds.delete(freeIndex);
      }

      const color = room.colors[freeIndex] || '#ef4444';
      send(ws, {
        type: 'joined',
        role: 'controller',
        code,
        index: freeIndex,
        color,
        maxPlayers: room.maxPlayers,
        teamMode: room.teamMode,
        colors: room.colors,
        playerNames: room.playerNames,
        matchConfig: room.matchConfig,
        matchStatus: room.matchStatus,
        lastGameState: room.lastGameState,
        winnerInfo: room.winnerInfo,
        chatHistory: room.chatHistory,
        connectedSlots: Array.from(room.players.keys()),
        spectatorCount: room.spectators ? room.spectators.size : 0
      });
      send(room.hostWs, {
        type: 'player_joined',
        index: freeIndex,
        username: room.playerNames[freeIndex],
        userId: ws.userId || null
      });
      syncSimRoster(room);
      broadcastRoomPlayers(room);
      notifyRoomsDirectory();
      return;
    }

    // ---- HOST starts or resets a match ----
    if (msg.type === 'match_started') {
      if (ws.role !== 'host' || !ws.roomCode) return;
      const room = rooms.get(ws.roomCode);
      if (!room) return;
      room.matchStatus = 'playing';
      room.winnerInfo = null;
      room.statsRecordedForMatch = false;
      if (msg.serverAuth !== undefined) room.serverAuth = Boolean(msg.serverAuth);
      if (msg.matchConfig && typeof msg.matchConfig === 'object') {
        room.matchConfig = { ...room.matchConfig, ...msg.matchConfig };
        room.maxPlayers = Math.min(Math.max(parseInt(room.matchConfig.maxPlayers, 10) || room.maxPlayers, 2), 6);
        room.teamMode = !!room.matchConfig.teamMode;
      }
      if (Array.isArray(msg.colors)) room.colors = msg.colors.slice(0, 6);
      if (Array.isArray(msg.playerNames)) {
        room.playerNames = msg.playerNames.slice(0, room.maxPlayers);
      }

      if (room.serverAuth) {
        room.inputQueue = [];
        room.lastInputSeq = [];
        const nowPerf = performance.now();
        room.sim = SumoPhysics.createSim({
          ...room.matchConfig,
          maxPlayers: room.maxPlayers,
          teamMode: room.teamMode,
          colors: room.colors,
          playerNames: room.playerNames,
          hostPlaysAsP1: room.hostPlaysAsP1,
          hostUsername: room.hostUsername,
          slot0Controller: room.players.has(0),
          status: 'playing',
          nowMs: nowPerf
        });
        broadcastToControllers(room, {
          type: 'match_started',
          serverAuth: true,
          matchStatus: room.matchStatus,
          matchConfig: room.matchConfig,
          colors: room.colors,
          playerNames: room.playerNames
        });
        emitSimSnapshot(room, nowPerf, true, true);
        ensureServerSimLoop();
      } else {
        broadcastToControllers(room, {
          type: 'match_started',
          matchStatus: room.matchStatus,
          matchConfig: room.matchConfig,
          colors: room.colors,
          playerNames: room.playerNames
        });
      }
      notifyRoomsDirectory();
      return;
    }

    // ---- HOST resets scores/positions during a server-authoritative match ----
    if (msg.type === 'reset_round') {
      if (ws.role !== 'host' || !ws.roomCode) return;
      const room = rooms.get(ws.roomCode);
      if (!room || !room.serverAuth || !room.sim) return;
      room.matchStatus = 'playing';
      room.winnerInfo = null;
      room.statsRecordedForMatch = false;
      room.inputQueue = [];
      const nowPerf = performance.now();
      SumoPhysics.resetMatch(room.sim, nowPerf);
      emitSimSnapshot(room, nowPerf, true, true);
      ensureServerSimLoop();
      notifyRoomsDirectory();
      return;
    }

    // (game_state, lunge, score_update, and ping_rtt are handled synchronously above for zero relay jitter)

    // ---- REAL-TIME ROOM CHAT & EMOJIS ----
    if (msg.type === 'chat_message') {
      if (!ws.roomCode || !ws.role) {
        send(ws, { type: 'chat_error', message: 'Join a room before sending chat messages.' });
        return;
      }
      const room = rooms.get(ws.roomCode);
      if (!room) return;

      const isAuthorizedMember =
        (ws.role === 'host' && room.hostWs === ws) ||
        (ws.role === 'controller' && room.players.get(ws.playerIndex) === ws) ||
        (ws.role === 'spectator' && room.spectators && room.spectators.has(ws));
      if (!isAuthorizedMember) {
        send(ws, { type: 'chat_error', message: 'Unauthorized room access.' });
        return;
      }

      const rawText = typeof msg.text === 'string' ? msg.text.trim() : '';
      if (!rawText || rawText.length > 300) {
        send(ws, { type: 'chat_error', message: 'Message must be 1 to 300 characters.' });
        return;
      }

      const senderName = ws.role === 'spectator'
        ? `${ws.username || ws.spectatorName || 'Spectator'} (Spec)`
        : (ws.username || (ws.role === 'host' ? 'Host' : `P${ws.playerIndex + 1}`));
      const chatPayload = {
        type: 'chat_message_received',
        id: crypto.randomUUID(),
        roomCode: room.code,
        sender: senderName,
        senderRole: ws.role,
        playerIndex: ws.playerIndex,
        color: ws.role === 'controller' ? (room.colors[ws.playerIndex] || '#f59e0b') : (ws.role === 'spectator' ? '#38bdf8' : '#f59e0b'),
        text: rawText,
        timestamp: Date.now()
      };
      room.chatHistory.push(chatPayload);
      if (room.chatHistory.length > 50) room.chatHistory.shift();
      broadcastToRoom(room, chatPayload);
      return;
    }

    // ---- GAME INVITATIONS OVER WEBSOCKET ----
    if (msg.type === 'game_invite') {
      if (!ws.userId) {
        send(ws, { type: 'game_invite_error', message: 'Sign in to invite friends.' });
        return;
      }
      const result = await inviteService.createInvite({
        fromUser: { _id: ws.userId, username: ws.username },
        toUserId: msg.toUserId,
        roomCode: msg.roomCode || ws.roomCode,
        roomsMap: rooms,
        presenceService
      });
      if (result.error) {
        send(ws, { type: 'game_invite_error', message: result.error });
      } else {
        send(ws, { type: 'game_invite_sent', invite: result.invite });
      }
      return;
    }

    if (msg.type === 'game_invite_respond') {
      if (!ws.userId) return;
      const result = inviteService.respondToInvite({
        inviteId: String(msg.inviteId || ''),
        userId: ws.userId,
        username: ws.username,
        accept: !!msg.accept,
        roomsMap: rooms,
        presenceService
      });
      send(ws, { type: 'game_invite_response_result', ...result });
      return;
    }
  }

  ws.on('close', async () => {
    let roomChanged = false;
    if (ws.role === 'host' && ws.roomCode) {
      const room = rooms.get(ws.roomCode);
      if (room && room.hostWs === ws) {
        if (room.serverAuth && room.matchStatus === 'playing' && room.players.size > 0) {
          // Host disconnected unexpectedly mid-match: keep server-authoritative match alive for joined players!
          room.hostWs = null;
          broadcastToControllers(room, { type: 'host_reconnecting', message: 'Host connection interrupted — match continues!' });
          if (room.hostGraceTimer) clearTimeout(room.hostGraceTimer);
          room.hostGraceTimer = setTimeout(() => {
            const cur = rooms.get(room.code);
            if (cur && !cur.hostWs && cur.players.size === 0) {
              rooms.delete(cur.code);
              notifyRoomsDirectory();
            }
          }, 60000);
          roomChanged = true;
        } else {
          if (room.hostGraceTimer) { clearTimeout(room.hostGraceTimer); room.hostGraceTimer = null; }
          broadcastToControllers(room, { type: 'host_left' });
          rooms.delete(ws.roomCode);
          roomChanged = true;
        }
      }
    }
    if (ws.role === 'controller' && ws.roomCode) {
      const room = rooms.get(ws.roomCode);
      if (room && room.players.get(ws.playerIndex) === ws) {
        const leftIdx = ws.playerIndex;
        room.players.delete(leftIdx);
        room.playerUserIds.delete(leftIdx);
        room.playerNames[leftIdx] = `P${leftIdx + 1}`;
        send(room.hostWs, { type: 'player_left', index: leftIdx });
        if (!room.hostWs && room.players.size === 0) {
          if (room.hostGraceTimer) { clearTimeout(room.hostGraceTimer); room.hostGraceTimer = null; }
          rooms.delete(room.code);
        } else {
          broadcastRoomPlayers(room);
        }
        roomChanged = true;
      }
    }
    if (ws.role === 'spectator' && ws.roomCode) {
      const room = rooms.get(ws.roomCode);
      if (room && room.spectators && room.spectators.delete(ws)) {
        broadcastRoomPlayers(room);
        roomChanged = true;
      }
    }
    if (roomChanged) notifyRoomsDirectory();
    await presenceService.detachSocket(ws);
  });
});

const wsHeartbeat = setInterval(() => {
  wss.clients.forEach((client) => {
    if (client.isAlive === false) return client.terminate();
    client.isAlive = false;
    try { client.ping(); } catch { }
  });
}, 25000);
wss.on('close', () => {
  clearInterval(wsHeartbeat);
  if (simLoopTimer) {
    clearInterval(simLoopTimer);
    simLoopTimer = null;
  }
});

const PORT = process.env.PORT || 3000;

async function startServer() {
  // Start HTTP/WebSocket listener immediately for fast cold-start /health & guest rooms;
  // connect MongoDB Atlas concurrently in background so port binding is never blocked.
  connectMongo().catch(() => {});
  await new Promise((resolve) => {
    server.listen(PORT, '0.0.0.0', () => {
      console.log('Sumo party server listening on', PORT);
      resolve();
    });
  });
}

if (require.main === module) {
  startServer();
}

module.exports = { app, server, startServer, rooms };
