const express = require('express');
const http = require('http');
const path = require('path');
const { WebSocketServer } = require('ws');

const app = express();
app.use(express.static(path.join(__dirname, 'public')));

app.get('/controller', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'controller.html'));
});
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'host.html'));
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// code -> { hostWs, maxPlayers, teamMode, colors, players: Map(index -> ws) }
const rooms = new Map();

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

wss.on('connection', (ws) => {
  ws.role = null;
  ws.roomCode = null;
  ws.playerIndex = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }

    // ---- HOST creates a room ----
    if (msg.type === 'create_room') {
      const code = makeRoomCode();
      const room = {
        code,
        hostWs: ws,
        maxPlayers: Math.min(Math.max(parseInt(msg.maxPlayers, 10) || 4, 2), 6),
        teamMode: !!msg.teamMode,
        colors: Array.isArray(msg.colors) ? msg.colors : [],
        players: new Map()
      };
      rooms.set(code, room);
      ws.role = 'host';
      ws.roomCode = code;
      send(ws, { type: 'room_created', code, maxPlayers: room.maxPlayers });
      return;
    }

    // ---- CONTROLLER joins a room ----
    if (msg.type === 'join_room') {
      const code = String(msg.code || '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room) { send(ws, { type: 'join_error', message: 'Room not found. Check the code.' }); return; }

      let freeIndex = -1;
      for (let i = 0; i < room.maxPlayers; i++) {
        if (!room.players.has(i)) { freeIndex = i; break; }
      }
      if (freeIndex === -1) { send(ws, { type: 'join_error', message: 'That room is full.' }); return; }

      room.players.set(freeIndex, ws);
      ws.role = 'controller';
      ws.roomCode = code;
      ws.playerIndex = freeIndex;

      const color = room.colors[freeIndex] || '#ef4444';
      send(ws, { type: 'joined', index: freeIndex, color, maxPlayers: room.maxPlayers, teamMode: room.teamMode });
      send(room.hostWs, { type: 'player_joined', index: freeIndex });
      return;
    }

    // ---- CONTROLLER presses the button ----
    if (msg.type === 'lunge') {
      if (ws.role !== 'controller' || !ws.roomCode) return;
      const room = rooms.get(ws.roomCode);
      if (!room) return;
      send(room.hostWs, { type: 'lunge', index: ws.playerIndex });
      return;
    }

    // ---- HOST reports a score update, relayed to controllers (optional UX) ----
    if (msg.type === 'score_update') {
      if (ws.role !== 'host' || !ws.roomCode) return;
      const room = rooms.get(ws.roomCode);
      if (!room) return;
      for (const [, pws] of room.players) send(pws, { type: 'score_update', scores: msg.scores });
      return;
    }
  });

  ws.on('close', () => {
    if (ws.role === 'host' && ws.roomCode) {
      const room = rooms.get(ws.roomCode);
      if (room) {
        for (const [, pws] of room.players) send(pws, { type: 'host_left' });
        rooms.delete(ws.roomCode);
      }
    }
    if (ws.role === 'controller' && ws.roomCode) {
      const room = rooms.get(ws.roomCode);
      if (room) {
        room.players.delete(ws.playerIndex);
        send(room.hostWs, { type: 'player_left', index: ws.playerIndex });
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Sumo party server listening on', PORT));
