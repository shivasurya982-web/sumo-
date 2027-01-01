require('dotenv').config();
const assert = require('assert');
const http = require('http');
const { spawn } = require('child_process');
const WebSocket = require('ws');
const { connectMongo, usersCol, friendshipsCol, siteStatsCol, toObjectId } = require('../db/mongo');

const PORT = 3499;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const WS_URL = `ws://127.0.0.1:${PORT}`;

function httpRequest(method, path, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const headers = {};
    if (data) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(data);
    }
    if (token) headers.Authorization = `Bearer ${token}`;

    const req = http.request(`${BASE_URL}${path}`, { method, headers }, (res) => {
      let raw = '';
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(raw); } catch { }
        resolve({ status: res.statusCode, headers: res.headers, raw, json });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function openWs() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function waitMsg(ws, type, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', handler);
      reject(new Error(`Timeout waiting for WS message: ${type}`));
    }, timeoutMs);
    function handler(raw) {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (msg.type === type) {
        clearTimeout(timer);
        ws.off('message', handler);
        resolve(msg);
      }
    }
    ws.on('message', handler);
  });
}

function startTestServer() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.js'], {
      env: { ...process.env, PORT: String(PORT) }
    });
    const timer = setTimeout(() => reject(new Error('Server startup timeout')), 25000);
    child.stdout.on('data', (d) => {
      if (d.toString().includes('listening')) {
        clearTimeout(timer);
        resolve(child);
      }
    });
    child.stderr.on('data', (d) => {
      process.stderr.write(`[server stderr] ${d}`);
    });
  });
}

(async () => {
  const suffix = Date.now().toString().slice(-6);
  const userA = { username: `SumoTestA_${suffix}`, email: `sumoa_${suffix}@test.local`, password: 'Password123!', hint: 'Sumo Pup' };
  const userB = { username: `SumoTestB_${suffix}`, email: `sumob_${suffix}@test.local`, password: 'Password123!', hint: 'Emerald Green' };
  const userC = { username: `SumoTestC_${suffix}`, email: `sumoc_${suffix}@test.local`, password: 'Password123!', hint: 'Tokyo Bay' };
  const createdIds = [];
  let matchesBefore = null;

  let srv = null;
  try {
    await connectMongo();
    const beforeDoc = await siteStatsCol().findOne({ _id: 'global' });
    matchesBefore = (beforeDoc && Number(beforeDoc.matchesPlayed)) || 0;
    srv = await startTestServer();
    console.log('1. Server started on port', PORT);

    // ---- HTTP Routes & Assets ----
    for (const p of [
      '/', '/controller', '/social', '/logo.png', '/healthz',
      '/shared/arena-renderer.js', '/shared/arena.css', '/shared/auth-client.js', '/shared/chat-widget.js',
      '/shared/pwa-install.js', '/manifest.webmanifest', '/sw.js',
      '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-512-maskable.png', '/icons/apple-touch-icon.png'
    ]) {
      const r = await httpRequest('GET', p);
      assert.strictEqual(r.status, 200, `Expected 200 for ${p}, got ${r.status}`);
    }
    const manifestRes = await httpRequest('GET', '/manifest.webmanifest');
    assert.strictEqual(manifestRes.status, 200);
    assert.strictEqual(manifestRes.json.name, 'Sumo Party');
    assert.strictEqual(manifestRes.json.display, 'standalone');
    assert.ok(Array.isArray(manifestRes.json.icons) && manifestRes.json.icons.some((i) => i.sizes === '192x192'));
    assert.ok(manifestRes.json.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'));
    const swRes = await httpRequest('GET', '/sw.js');
    assert.strictEqual(swRes.status, 200);
    assert.ok(String(swRes.headers['cache-control'] || '').includes('no-cache'));
    const health = await httpRequest('GET', '/healthz');
    assert.strictEqual(health.json.ok, true);
    assert.strictEqual(health.json.db, true, 'MongoDB Atlas must be connected');
    console.log('2. All HTTP endpoints & MongoDB Atlas health verified');

    // ---- Guest Gameplay + Option A Multi-Device Sync ----
    const hostWs = await openWs();
    hostWs.send(JSON.stringify({ type: 'create_room', maxPlayers: 6, teamMode: true, colors: ['#ef4444', '#3b82f6', '#10b981', '#a855f7', '#f472b6', '#fbbf24'], matchRule: 'rounds', targetWins: 5 }));
    const created = await waitMsg(hostWs, 'room_created');
    assert.strictEqual(created.code.length, 4);
    assert.strictEqual(created.maxPlayers, 6);

    const g1 = await openWs();
    const g2 = await openWs();
    g1.send(JSON.stringify({ type: 'join_room', code: created.code }));
    const j1 = await waitMsg(g1, 'joined');
    g2.send(JSON.stringify({ type: 'join_room', code: created.code }));
    const j2 = await waitMsg(g2, 'joined');
    assert.strictEqual(j1.index, 0);
    assert.strictEqual(j2.index, 1);

    // Invalid code check
    const gBad = await openWs();
    gBad.send(JSON.stringify({ type: 'join_room', code: 'ZZZZ' }));
    const badJoin = await waitMsg(gBad, 'join_error');
    assert.ok(badJoin.message.includes('not found'));
    gBad.close();

    // Sync match_started & game_state
    hostWs.send(JSON.stringify({ type: 'match_started', matchConfig: { maxPlayers: 6, teamMode: true, matchRule: 'rounds', targetWins: 5 } }));
    await Promise.all([waitMsg(g1, 'match_started'), waitMsg(g2, 'match_started')]);

    hostWs.send(JSON.stringify({ type: 'game_state', seq: 10, status: 'playing', players: [{ i: 0, x: 200, y: 210, a: 45, s: 2, vx: 3.5, push: true }, { i: 1, x: 300, y: 210, a: 180, s: 1, push: false }] }));
    const [gs1, gs2] = await Promise.all([waitMsg(g1, 'game_state'), waitMsg(g2, 'game_state')]);
    assert.strictEqual(gs1.players[0].x, 200);
    assert.strictEqual(gs1.players[0].vx, 3.5);
    assert.strictEqual(gs1.seq, 10);
    assert.strictEqual(gs1.timeRemaining, undefined, 'Wire game_state omits null fields for lower bandwidth');
    assert.strictEqual(gs2.players[0].s, 2);

    // Fast RTT ping check + developer debug telemetry
    const pingSent = Date.now();
    g1.send(JSON.stringify({ type: 'ping_rtt', t: pingSent, debug: true }));
    const pongMsg = await waitMsg(g1, 'pong_rtt');
    assert.strictEqual(pongMsg.t, pingSent);
    assert.ok(pongMsg.perf && pongMsg.perf.stateCount >= 1);

    // Individual PUSH control enforcement
    g2.send(JSON.stringify({ type: 'lunge', index: 0 }));
    const l2 = await waitMsg(hostWs, 'lunge');
    assert.strictEqual(l2.index, 1, 'Controller 2 lunge must strictly affect player index 1');

    // Reconnect restores latest valid game state
    g2.close();
    await waitMsg(hostWs, 'player_left');
    const g2Re = await openWs();
    g2Re.send(JSON.stringify({ type: 'join_room', code: created.code, reconnectIndex: 1 }));
    const j2Re = await waitMsg(g2Re, 'joined');
    assert.strictEqual(j2Re.index, 1);
    assert.strictEqual(j2Re.lastGameState.players[0].s, 2);

    g1.close(); g2Re.close(); hostWs.close();

    // ---- Server-Authoritative Physics Simulation + Input Ack + Parity ----
    const fsSync = require('fs');
    const pathMod = require('path');
    const backendPhysSrc = fsSync.readFileSync(pathMod.resolve(__dirname, '..', 'services', 'sumo-physics.js'), 'utf8');
    const frontendPhysSrc = fsSync.readFileSync(pathMod.resolve(__dirname, '..', '..', 'frontend', 'public', 'shared', 'sumo-physics.js'), 'utf8');
    assert.strictEqual(backendPhysSrc, frontendPhysSrc, 'Frontend & backend sumo-physics.js must stay identical');

    const authHost = await openWs();
    authHost.send(JSON.stringify({ type: 'create_room', serverAuth: true, hostPlaysAsP1: true, maxPlayers: 2, matchRule: 'rounds', targetWins: 3 }));
    const authCreated = await waitMsg(authHost, 'room_created');
    const authGuest = await openWs();
    authGuest.send(JSON.stringify({ type: 'join_room', code: authCreated.code }));
    const authJoined = await waitMsg(authGuest, 'joined');
    assert.strictEqual(authJoined.index, 1, 'With hostPlaysAsP1=true, joined player gets slot 1');

    authHost.send(JSON.stringify({ type: 'match_started', serverAuth: true, matchConfig: { maxPlayers: 2, matchRule: 'rounds', targetWins: 3 } }));
    await waitMsg(authGuest, 'match_started');

    // Send sequenced inputs from both Host (P1 slot 0) and Guest (P2 slot 1)
    authHost.send(JSON.stringify({ type: 'lunge', seq: 1, index: 0, a: 0 }));
    authGuest.send(JSON.stringify({ type: 'lunge', seq: 1, a: 180 }));
    // Out-of-order / duplicate input should not regress ack
    authGuest.send(JSON.stringify({ type: 'lunge', seq: 1, a: 180 }));

    let hostSawAck = false;
    let guestSawAck = false;
    const deadlineAck = Date.now() + 3000;
    await new Promise((resolve, reject) => {
      function checkSnap(who, m) {
        if (m.type !== 'game_state' || !Array.isArray(m.players)) return;
        const p0 = m.players.find((p) => p.i === 0);
        const p1 = m.players.find((p) => p.i === 1);
        if (who === 'h' && p0 && p0.ak === 1) hostSawAck = true;
        if (who === 'g' && p1 && p1.ak === 1) guestSawAck = true;
        if (hostSawAck && guestSawAck) {
          authHost.off('message', onH);
          authGuest.off('message', onG);
          resolve();
        }
      }
      function onH(raw) { try { checkSnap('h', JSON.parse(raw.toString())); } catch {} }
      function onG(raw) { try { checkSnap('g', JSON.parse(raw.toString())); } catch {} }
      authHost.on('message', onH);
      authGuest.on('message', onG);
      const t = setInterval(() => {
        if (hostSawAck && guestSawAck) { clearInterval(t); return; }
        if (Date.now() > deadlineAck) {
          clearInterval(t);
          authHost.off('message', onH);
          authGuest.off('message', onG);
          reject(new Error(`Timeout waiting for serverAuth input acks (host=${hostSawAck}, guest=${guestSawAck})`));
        }
      }, 30);
    });

    authGuest.send(JSON.stringify({ type: 'ping_rtt', t: Date.now(), debug: true }));
    const srvDebug = await waitMsg(authGuest, 'pong_rtt');
    assert.ok(srvDebug.perf && srvDebug.perf.activeSimRooms >= 1, 'Expected activeSimRooms telemetry');

    // Bunched pushes during cooldown must buffer and both execute (ak === 2)
    authGuest.send(JSON.stringify({ type: 'lunge', seq: 2, a: 180 }));
    await new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('Bunched push seq=2 never acknowledged')), 2000);
      authGuest.on('message', function fn(raw) {
        const m = JSON.parse(raw.toString());
        if (m.type === 'game_state' && m.players && m.players[1] && m.players[1].ak === 2) {
          clearTimeout(to);
          authGuest.off('message', fn);
          resolve();
        }
      });
    });

    // Mid-match guest reconnect resets seq expectation so fresh seq=1 works cleanly
    authGuest.close();
    await waitMsg(authHost, 'player_left');
    const authGuestRe = await openWs();
    authGuestRe.send(JSON.stringify({ type: 'join_room', code: authCreated.code, reconnectIndex: 1 }));
    const rej = await waitMsg(authGuestRe, 'joined');
    assert.strictEqual(rej.index, 1);
    authGuestRe.send(JSON.stringify({ type: 'lunge', seq: 1, a: 180 }));
    await new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('Post-reconnect seq=1 was ignored')), 2000);
      authGuestRe.on('message', function fn(raw) {
        const m = JSON.parse(raw.toString());
        if (m.type === 'game_state' && m.players && m.players[1] && m.players[1].ak === 1) {
          clearTimeout(to);
          authGuestRe.off('message', fn);
          resolve();
        }
      });
    });

    // Host accidental disconnect keeps serverAuth match alive for joined player!
    authHost.close();
    await waitMsg(authGuestRe, 'host_reconnecting');
    const postHostDropSnap = await waitMsg(authGuestRe, 'game_state');
    assert.strictEqual(postHostDropSnap.status, 'playing', 'Server sim must stay playing after accidental host disconnect');
    authGuestRe.close();
    console.log('3. Guest gameplay, serverAuth 60Hz sim + bunched push + mid-match reconnect + host-drop resilience verified');

    // ---- Accounts, Auth, Profiles ----
    const shortPw = await httpRequest('POST', '/api/auth/register', { ...userA, password: 'short', confirmPassword: 'short' });
    assert.strictEqual(shortPw.status, 400);

    const regA = await httpRequest('POST', '/api/auth/register', { ...userA, confirmPassword: userA.password });
    assert.strictEqual(regA.status, 201);
    assert.ok(regA.json.token);
    assert.strictEqual(regA.json.user.hasHint, true);
    assert.strictEqual(regA.json.user.hintAnswer, undefined);
    assert.strictEqual(regA.json.user.hintAnswerHash, undefined);
    createdIds.push(regA.json.user.id);

    const dupUsername = await httpRequest('POST', '/api/auth/register', { username: userA.username.toLowerCase(), email: 'other@test.local', password: 'Password123!', confirmPassword: 'Password123!', hint: 'Mochi' });
    assert.strictEqual(dupUsername.status, 409);

    const dupEmail = await httpRequest('POST', '/api/auth/register', { username: `Other_${suffix}`, email: userA.email, password: 'Password123!', confirmPassword: 'Password123!', hint: 'Mochi' });
    assert.strictEqual(dupEmail.status, 409);

    const regB = await httpRequest('POST', '/api/auth/register', { ...userB, confirmPassword: userB.password });
    assert.strictEqual(regB.status, 201);
    createdIds.push(regB.json.user.id);

    const regC = await httpRequest('POST', '/api/auth/register', { ...userC, confirmPassword: userC.password });
    assert.strictEqual(regC.status, 201);
    createdIds.push(regC.json.user.id);

    const badPass = await httpRequest('POST', '/api/auth/login', { identifier: userA.email, password: 'wrong' });
    assert.strictEqual(badPass.status, 401);

    const loginEmail = await httpRequest('POST', '/api/auth/login', { identifier: userA.email, password: userA.password });
    assert.strictEqual(loginEmail.status, 200);
    const tokenA = loginEmail.json.token;
    const tokenB = regB.json.token;
    const tokenC = regC.json.token;

    const loginUser = await httpRequest('POST', '/api/auth/login', { identifier: userA.username, password: userA.password });
    assert.strictEqual(loginUser.status, 200);

    // Public profile privacy check (no email / passwordHash / hintAnswerHash)
    const pubProf = await httpRequest('GET', `/api/profile/${encodeURIComponent(userA.username)}`);
    assert.strictEqual(pubProf.status, 200);
    assert.strictEqual(pubProf.json.profile.email, undefined);
    assert.strictEqual(pubProf.json.profile.passwordHash, undefined);
    assert.strictEqual(pubProf.json.profile.hintAnswerHash, undefined);
    assert.strictEqual(pubProf.json.profile.hintAnswer, undefined);

    // Logout token revocation check
    const logoutRes = await httpRequest('POST', '/api/auth/logout', {}, loginUser.json.token);
    assert.strictEqual(logoutRes.status, 200);
    const afterLogout = await httpRequest('GET', '/api/auth/me', null, loginUser.json.token);
    assert.strictEqual(afterLogout.status, 401);
    console.log('4. Accounts, bcrypt, JWT, logout revocation & profile privacy verified');

    // ---- Presence (Multi-tab) + Friends ----
    const wsA1 = await openWs();
    const wsA2 = await openWs();
    const wsB = await openWs();

    wsA1.send(JSON.stringify({ type: 'authenticate', token: tokenA }));
    await waitMsg(wsA1, 'authenticated');
    wsA2.send(JSON.stringify({ type: 'authenticate', token: tokenA }));
    await waitMsg(wsA2, 'authenticated');
    wsB.send(JSON.stringify({ type: 'authenticate', token: tokenB }));
    await waitMsg(wsB, 'authenticated');

    // Search user
    const searchRes = await httpRequest('GET', `/api/friends/search?q=${encodeURIComponent(userB.username)}`, null, tokenA);
    assert.strictEqual(searchRes.status, 200);
    assert.strictEqual(searchRes.json.users[0].username, userB.username);
    assert.strictEqual(searchRes.json.users[0].online, true);

    // Self-request prevention
    const selfReq = await httpRequest('POST', '/api/friends/request', { toUserId: regA.json.user.id }, tokenA);
    assert.strictEqual(selfReq.status, 400);

    // Send request A -> B, receive WS notification, prevent duplicate
    const [recvNotif, reqAB] = await Promise.all([
      waitMsg(wsB, 'friend_request_received'),
      httpRequest('POST', '/api/friends/request', { toUserId: regB.json.user.id }, tokenA)
    ]);
    assert.strictEqual(reqAB.status, 201);
    assert.strictEqual(recvNotif.fromUser.username, userA.username);

    const dupReq = await httpRequest('POST', '/api/friends/request', { toUserId: regB.json.user.id }, tokenA);
    assert.strictEqual(dupReq.status, 409);

    // Accept request
    const [, accRes] = await Promise.all([
      waitMsg(wsA1, 'friend_request_accepted'),
      httpRequest('POST', '/api/friends/accept', { requestId: reqAB.json.requestId }, tokenB)
    ]);
    assert.strictEqual(accRes.status, 200);

    // Multi-device presence check: closing wsA1 must keep A online for B because wsA2 is still open!
    wsA1.close();
    await new Promise((r) => setTimeout(r, 250));
    let friendsOfB = await httpRequest('GET', '/api/friends/list', null, tokenB);
    assert.strictEqual(friendsOfB.json.friends[0].online, true, 'User A must remain online while wsA2 is open');

    // Closing wsA2 must mark A offline and emit user_offline to B
    const pOffline = waitMsg(wsB, 'user_offline');
    wsA2.close();
    const offMsg = await pOffline;
    assert.strictEqual(offMsg.username, userA.username);

    // Reconnect A for invite & gameplay test
    const wsA = await openWs();
    const pOnline = waitMsg(wsB, 'user_online');
    wsA.send(JSON.stringify({ type: 'authenticate', token: tokenA }));
    await waitMsg(wsA, 'authenticated');
    await pOnline;
    console.log('5. Friends & multi-device real-time presence verified');

    // ---- Game Invitations + Authenticated Gameplay + Chat + Emojis + Stats ----
    wsA.send(JSON.stringify({ type: 'create_room', maxPlayers: 2, teamMode: false, colors: ['#ef4444', '#3b82f6'], matchRule: 'rounds', targetWins: 3 }));
    const authRoom = await waitMsg(wsA, 'room_created');

    // Non-friend C cannot be invited
    const nonFriendInv = await httpRequest('POST', '/api/invites/send', { toUserId: regC.json.user.id, roomCode: authRoom.code }, tokenA);
    assert.strictEqual(nonFriendInv.status, 400);

    // Invite friend B
    const [invMsg, invRes] = await Promise.all([
      waitMsg(wsB, 'game_invite_received'),
      httpRequest('POST', '/api/invites/send', { toUserId: regB.json.user.id, roomCode: authRoom.code }, tokenA)
    ]);
    assert.strictEqual(invRes.status, 200);
    assert.strictEqual(invMsg.roomCode, authRoom.code);

    // Accept invite
    const [, respInv] = await Promise.all([
      waitMsg(wsA, 'game_invite_accepted'),
      httpRequest('POST', '/api/invites/respond', { inviteId: invMsg.inviteId, accept: true }, tokenB)
    ]);
    assert.strictEqual(respInv.status, 200);
    assert.strictEqual(respInv.json.roomCode, authRoom.code);

    // B joins room -> username appears in playerNames
    wsB.send(JSON.stringify({ type: 'join_room', code: authRoom.code }));
    const joinedB = await waitMsg(wsB, 'joined');
    assert.strictEqual(joinedB.playerNames[joinedB.index], userB.username);

    // Chat + Emoji-only message
    const pChatHost = waitMsg(wsA, 'chat_message_received');
    const pChatB = waitMsg(wsB, 'chat_message_received');
    wsB.send(JSON.stringify({ type: 'chat_message', text: '🔥🏆' }));
    const [chH, chB] = await Promise.all([pChatHost, pChatB]);
    assert.strictEqual(chH.sender, userB.username);
    assert.strictEqual(chH.text, '🔥🏆');
    assert.ok(chB.timestamp);

    // Outsider C cannot send chat to authRoom before joining
    const wsC = await openWs();
    wsC.send(JSON.stringify({ type: 'authenticate', token: tokenC }));
    await waitMsg(wsC, 'authenticated');
    wsC.send(JSON.stringify({ type: 'chat_message', text: 'intruder' }));
    const chatErr = await waitMsg(wsC, 'chat_error');
    assert.ok(chatErr.message);

    // Now C joins authRoom as slot 1 (3-device match: Host A, Player B slot 0, Player C slot 1)
    wsC.send(JSON.stringify({ type: 'join_room', code: authRoom.code }));
    const joinedC = await waitMsg(wsC, 'joined');
    assert.strictEqual(joinedC.index, 1);
    assert.strictEqual(joinedC.playerNames[1], userC.username);

    // Finish match -> verify MongoDB stats updated for B (winner) and C (loser)
    wsA.send(JSON.stringify({ type: 'match_started' }));
    await Promise.all([waitMsg(wsB, 'match_started'), waitMsg(wsC, 'match_started')]);
    wsA.send(JSON.stringify({
      type: 'game_state',
      status: 'finished',
      players: [
        { i: 0, x: 170, y: 210, a: 0, s: 3, push: false },
        { i: 1, x: 330, y: 210, a: 180, s: 1, push: false }
      ],
      winner: { title: `${userB.username} Wins!`, subtitle: 'First to 3' }
    }));
    await Promise.all([waitMsg(wsB, 'game_state'), waitMsg(wsC, 'game_state')]);
    await new Promise((r) => setTimeout(r, 500));

    const profB = await httpRequest('GET', '/api/profile/me', null, tokenB);
    const profC = await httpRequest('GET', '/api/profile/me', null, tokenC);
    assert.strictEqual(profB.json.profile.gamesPlayed, 1);
    assert.strictEqual(profB.json.profile.gamesWon, 1);
    assert.strictEqual(profB.json.profile.winPercentage, 100);
    assert.strictEqual(profC.json.profile.gamesPlayed, 1);
    assert.strictEqual(profC.json.profile.gamesLost, 1);
    assert.strictEqual(profC.json.profile.winPercentage, 0);
    wsC.close();
    console.log('6. Invitations, chat, emojis, outsider protection & match stats verified');

    // Remove friend test
    const remRes = await httpRequest('DELETE', `/api/friends/${encodeURIComponent(regB.json.user.id)}`, null, tokenA);
    assert.strictEqual(remRes.status, 200);

    // Search by Player ID (e.g. SUMO-XXXXXX)
    const idSearchRes = await httpRequest('GET', `/api/friends/search?q=${encodeURIComponent(regC.json.user.playerId)}`, null, tokenA);
    assert.strictEqual(idSearchRes.status, 200);
    assert.strictEqual(idSearchRes.json.users.length, 1);
    assert.strictEqual(idSearchRes.json.users[0].username, userC.username);

    // Edit username + duplicate protection
    const newName = `Renamed_${suffix}`;
    const dupRename = await httpRequest('PATCH', '/api/profile/username', { username: userB.username }, tokenC);
    assert.strictEqual(dupRename.status, 409);
    const renameRes = await httpRequest('PATCH', '/api/profile/username', { username: newName }, tokenC);
    assert.strictEqual(renameRes.status, 200);
    assert.strictEqual(renameRes.json.profile.username, newName);
    const tokenC2 = renameRes.json.token;

    // Upload custom avatar image + persist
    const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    const avatarRes = await httpRequest('PATCH', '/api/profile/avatar', { avatarImage: tinyPng }, tokenC2);
    assert.strictEqual(avatarRes.status, 200);
    assert.strictEqual(avatarRes.json.profile.avatarImage, tinyPng);

    // Local vs-AI match MUST NOT increase wins or gamesPlayed (real-player matches only)
    const localMatchRes = await httpRequest('POST', '/api/profile/record-local-match', { won: true, tie: false, mode: 'ai' }, tokenC2);
    assert.strictEqual(localMatchRes.status, 200);
    assert.strictEqual(localMatchRes.json.ignored, true);
    assert.strictEqual(localMatchRes.json.profile.gamesPlayed, 1);
    assert.strictEqual(localMatchRes.json.profile.gamesWon, 0);
    assert.strictEqual(localMatchRes.json.profile.gamesLost, 1);
    assert.strictEqual(localMatchRes.json.profile.winPercentage, 0);

    // Delete account + token invalidation
    const delAccRes = await httpRequest('DELETE', '/api/profile/me', {}, tokenC2);
    assert.strictEqual(delAccRes.status, 200);
    const afterDelMe = await httpRequest('GET', '/api/profile/me', null, tokenC2);
    assert.strictEqual(afterDelMe.status, 401);
    console.log('7. ID search, username edit, avatar upload, local stats & account deletion verified');

    // ---- Stage 8: Live Rooms Directory, Join Requests, Kick, Spectator & close_room ----
    // Close existing authRoom cleanly first
    wsA.send(JSON.stringify({ type: 'close_room' }));
    await waitMsg(wsB, 'host_left');
    const myActiveAfterClose = await httpRequest('GET', '/api/rooms/my-active', null, tokenA);
    assert.strictEqual(myActiveAfterClose.json.room, null);

    // Host A opens a fresh 2-player room
    wsA.send(JSON.stringify({ type: 'create_room', maxPlayers: 2, teamMode: false, colors: ['#ef4444', '#3b82f6'] }));
    const room8 = await waitMsg(wsA, 'room_created');

    // User B sees the room in /api/rooms/active and requests to join
    const activeRoomsRes = await httpRequest('GET', '/api/rooms/active', null, tokenB);
    assert.ok(activeRoomsRes.json.rooms.some((r) => r.code === room8.code));

    const [hostJoinReq, reqJoinRes] = await Promise.all([
      waitMsg(wsA, 'room_join_request_received'),
      httpRequest('POST', `/api/rooms/${room8.code}/request-join`, {}, tokenB)
    ]);
    assert.strictEqual(reqJoinRes.status, 201);
    assert.strictEqual(hostJoinReq.request.username, userB.username);

    // Host approves B's join request
    const [bApproved] = await Promise.all([
      waitMsg(wsB, 'room_join_approved'),
      (async () => { wsA.send(JSON.stringify({ type: 'respond_join_request', userId: regB.json.user.id, accept: true })); })()
    ]);
    assert.strictEqual(bApproved.roomCode, room8.code);

    // B and Guest 1 fill the 2 playing slots
    wsB.send(JSON.stringify({ type: 'join_room', code: room8.code }));
    const bJoined8 = await waitMsg(wsB, 'joined');
    assert.strictEqual(bJoined8.role, 'controller');

    const gFill = await openWs();
    gFill.send(JSON.stringify({ type: 'join_room', code: room8.code }));
    const gFillJoined = await waitMsg(gFill, 'joined');
    assert.strictEqual(gFillJoined.role, 'controller');

    // 3rd client joins full 2-slot room -> enters Spectator mode, receives game_state, can cheer/chat, cannot lunge
    const specWs = await openWs();
    specWs.send(JSON.stringify({ type: 'join_room', code: room8.code }));
    const specJoined = await waitMsg(specWs, 'joined');
    assert.strictEqual(specJoined.role, 'spectator');

    const [specChatHost] = await Promise.all([
      waitMsg(wsA, 'chat_message_received'),
      (async () => { specWs.send(JSON.stringify({ type: 'chat_message', text: 'Go Sumo!' })); })()
    ]);
    assert.strictEqual(specChatHost.senderRole, 'spectator');
    assert.strictEqual(specChatHost.text, 'Go Sumo!');

    // Host kicks B from slot 0
    const [kickedMsg] = await Promise.all([
      waitMsg(wsB, 'kicked'),
      (async () => { wsA.send(JSON.stringify({ type: 'kick_player', index: bJoined8.index })); })()
    ]);
    assert.ok(kickedMsg.message);

    gFill.close();
    specWs.close();
    console.log('8. Room directory, join requests, kick, spectator mode & close_room verified');

    wsA.close();
    wsB.close();
    console.log('ALL TESTS PASSED!');
  } catch (err) {
    console.error('TEST FAILED:', err);
    process.exitCode = 1;
  } finally {
    if (srv) srv.kill();
    try {
      await connectMongo();
      for (const id of createdIds) {
        await friendshipsCol().deleteMany({ $or: [{ fromUser: id }, { toUser: id }] });
        const oid = toObjectId(id);
        if (oid) await usersCol().deleteOne({ _id: oid });
      }
      if (matchesBefore !== null) {
        const afterDoc = await siteStatsCol().findOne({ _id: 'global' });
        const matchesAfter = (afterDoc && Number(afterDoc.matchesPlayed)) || 0;
        const testMatchesDelta = Math.max(0, matchesAfter - matchesBefore);
        if (testMatchesDelta > 0) {
          await siteStatsCol().updateOne({ _id: 'global' }, { $inc: { matchesPlayed: -testMatchesDelta } });
        }
      }
      console.log('Cleaned up test records from MongoDB Atlas');
    } catch (e) {
      console.error('Cleanup warning:', e.message);
    }
    process.exit(process.exitCode || 0);
  }
})();
