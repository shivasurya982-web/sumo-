const { isDbReady, friendshipsCol, usersCol, toObjectId, getEquippedFrameForUser } = require('../db/mongo');

class PresenceService {
  constructor() {
    // userId (string) -> Set<WebSocket>
    this.userSockets = new Map();
  }

  isOnline(userId) {
    if (!userId) return false;
    const set = this.userSockets.get(String(userId));
    return !!(set && set.size > 0);
  }

  getConnectionCount(userId) {
    const set = this.userSockets.get(String(userId));
    return set ? set.size : 0;
  }

  sendToUser(userId, obj) {
    const set = this.userSockets.get(String(userId));
    if (!set) return false;
    const raw = JSON.stringify(obj);
    let sent = false;
    for (const sock of set) {
      if (sock.readyState === sock.OPEN) {
        sock.send(raw);
        sent = true;
      }
    }
    return sent;
  }

  async getAcceptedFriendIds(userId) {
    if (!isDbReady()) return [];
    const uid = String(userId);
    const docs = await friendshipsCol()
      .find({
        status: 'accepted',
        $or: [{ fromUser: uid }, { toUser: uid }]
      })
      .toArray();
    return docs.map((d) => (d.fromUser === uid ? d.toUser : d.fromUser));
  }

  async notifyFriendsPresence(userId, username, online) {
    try {
      const friendIds = await this.getAcceptedFriendIds(userId);
      const eventType = online ? 'user_online' : 'user_offline';
      for (const fid of friendIds) {
        this.sendToUser(fid, { type: eventType, userId: String(userId), username });
        this.sendToUser(fid, { type: 'presence_update', userId: String(userId), username, online });
      }
    } catch (err) {
      console.error('[Presence] Failed to notify friends:', err.message);
    }
  }

  async attachSocket(user, ws, authMeta = null) {
    if (!user || !ws || ws.readyState !== ws.OPEN) return;
    const userId = String(user._id);
    // If socket was previously authenticated as another user, detach first
    if (ws.userId && ws.userId !== userId) {
      await this.detachSocket(ws);
    }
    if (ws.readyState !== ws.OPEN) return;

    ws.userId = userId;
    ws.username = user.username;
    ws.playerId = user.playerId;
    ws.avatar = user.avatar || 'sumo-red';
    ws.avatarImage = user.avatarImage || '';
    ws.equippedFrame = getEquippedFrameForUser(user);
    ws.authJti = authMeta && authMeta.jti ? String(authMeta.jti) : null;
    ws.authTokenVersion = authMeta && Number.isInteger(authMeta.tv) ? authMeta.tv : (user.tokenVersion || 0);

    let set = this.userSockets.get(userId);
    if (!set) {
      set = new Set();
      this.userSockets.set(userId, set);
    }
    // Prune any stale non-OPEN sockets before computing online transition
    for (const existing of set) {
      if (!existing || existing.readyState !== existing.OPEN) {
        set.delete(existing);
      }
    }
    const wasOffline = set.size === 0;
    set.add(ws);

    if (isDbReady()) {
      const oid = toObjectId(userId);
      if (oid) {
        usersCol().updateOne({ _id: oid }, { $set: { lastSeen: new Date() } }).catch(() => {});
      }
    }

    if (wasOffline) {
      this.notifyFriendsPresence(userId, user.username, true);
    }
  }

  async detachSocket(ws) {
    const userId = ws.userId;
    if (!userId) return;
    const username = ws.username;

    const set = this.userSockets.get(userId);
    if (set) {
      set.delete(ws);
      if (set.size === 0) {
        this.userSockets.delete(userId);
        if (isDbReady()) {
          const oid = toObjectId(userId);
          if (oid) {
            usersCol().updateOne({ _id: oid }, { $set: { lastSeen: new Date() } }).catch(() => {});
          }
        }
        this.notifyFriendsPresence(userId, username, false);
      }
    }
    ws.userId = null;
    ws.username = null;
    ws.playerId = null;
    ws.avatar = null;
    ws.avatarImage = null;
    ws.authJti = null;
    ws.authTokenVersion = null;
  }

  async revokeSessionsForUser(userId, keepJti = null, reason = 'Your password was changed. Please sign in again.') {
    const uid = String(userId || '');
    if (!uid) return 0;
    const set = this.userSockets.get(uid);
    if (!set || set.size === 0) return 0;

    let revokedCount = 0;
    const snapshot = Array.from(set);
    for (const sock of snapshot) {
      if (keepJti && sock.authJti === keepJti) continue;
      revokedCount += 1;
      try {
        if (sock.readyState === sock.OPEN) {
          sock.send(JSON.stringify({ type: 'session_revoked', reason }));
        }
      } catch {}
      await this.detachSocket(sock);
    }
    return revokedCount;
  }
}

module.exports = PresenceService;
