const { isDbReady, friendshipsCol, usersCol, toObjectId } = require('../db/mongo');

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

  async attachSocket(user, ws) {
    const userId = String(user._id);
    // If socket was previously authenticated as another user, detach first
    if (ws.userId && ws.userId !== userId) {
      await this.detachSocket(ws);
    }

    ws.userId = userId;
    ws.username = user.username;
    ws.playerId = user.playerId;
    ws.avatar = user.avatar || 'sumo-red';

    let set = this.userSockets.get(userId);
    if (!set) {
      set = new Set();
      this.userSockets.set(userId, set);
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
      await this.notifyFriendsPresence(userId, user.username, true);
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
        await this.notifyFriendsPresence(userId, username, false);
      }
    }
    ws.userId = null;
    ws.username = null;
    ws.playerId = null;
    ws.avatar = null;
  }
}

module.exports = PresenceService;
