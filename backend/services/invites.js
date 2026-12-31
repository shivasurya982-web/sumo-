const crypto = require('crypto');
const { isDbReady, friendshipsCol } = require('../db/mongo');

const INVITE_TTL_MS = 120 * 1000; // 2 minutes

class InviteService {
  constructor() {
    // inviteId -> { id, fromUserId, fromUsername, toUserId, roomCode, status, createdAt, expiresAt, timer }
    this.invites = new Map();
  }

  pairKey(a, b) {
    const s1 = String(a);
    const s2 = String(b);
    return s1 < s2 ? `${s1}:${s2}` : `${s2}:${s1}`;
  }

  async areAcceptedFriends(userA, userB) {
    if (!isDbReady()) return false;
    const key = this.pairKey(userA, userB);
    const rel = await friendshipsCol().findOne({ pairKey: key, status: 'accepted' });
    return !!rel;
  }

  isRoomOpen(room) {
    return !!(room && room.hostWs && room.hostWs.readyState === room.hostWs.OPEN);
  }

  findUserActiveRoom(userId, roomsMap) {
    const uid = String(userId);
    for (const [, room] of roomsMap) {
      if (!this.isRoomOpen(room)) continue;
      if (room.hostWs && room.hostWs.userId === uid) return room;
      for (const [, pws] of room.players) {
        if (pws && pws.userId === uid) return room;
      }
      if (room.spectators) {
        for (const sws of room.spectators) {
          if (sws && sws.userId === uid) return room;
        }
      }
    }
    return null;
  }

  hasRoomCapacity(room) {
    // Active rooms allow up to maxPlayers fighters AND additional spectators to watch live
    return this.isRoomOpen(room);
  }

  hasFreePlayerSlot(room) {
    if (!room) return false;
    const minSlot = room.hostPlaysAsP1 ? 1 : 0;
    for (let i = minSlot; i < room.maxPlayers; i++) {
      if (!room.players.has(i)) return true;
    }
    return false;
  }

  cleanupInvite(inviteId) {
    const inv = this.invites.get(inviteId);
    if (inv && inv.timer) clearTimeout(inv.timer);
    this.invites.delete(inviteId);
  }

  getPendingForUser(userId, roomsMap) {
    const uid = String(userId);
    const now = Date.now();
    const list = [];
    for (const [id, inv] of this.invites) {
      if (inv.status !== 'pending') continue;
      if (now > inv.expiresAt) {
        inv.status = 'expired';
        this.cleanupInvite(id);
        continue;
      }
      if (inv.toUserId === uid) {
        const room = roomsMap ? roomsMap.get(inv.roomCode) : null;
        if (!room || !this.hasRoomCapacity(room)) continue;
        list.push({
          inviteId: inv.id,
          fromUserId: inv.fromUserId,
          fromUsername: inv.fromUsername,
          roomCode: inv.roomCode,
          expiresAt: inv.expiresAt
        });
      }
    }
    return list;
  }

  async createInvite({ fromUser, toUserId, roomCode, roomsMap, presenceService }) {
    const fromId = String(fromUser._id || fromUser.id);
    const toId = String(toUserId || '');

    if (!toId || fromId === toId) {
      return { error: 'Invalid invite target.' };
    }

    const isFriend = await this.areAcceptedFriends(fromId, toId);
    if (!isFriend) {
      return { error: 'You can only invite accepted friends.' };
    }

    if (!presenceService.isOnline(toId)) {
      return { error: 'That friend is currently offline.' };
    }

    let room = roomCode ? roomsMap.get(String(roomCode).toUpperCase().trim()) : null;
    if (!room) {
      room = this.findUserActiveRoom(fromId, roomsMap);
    }
    if (!room) {
      return { error: 'Create or join a game room first before inviting friends.' };
    }

    // Verify sender actually belongs to this room (host or joined controller)
    const senderInRoom =
      (room.hostWs && room.hostWs.userId === fromId) ||
      Array.from(room.players.values()).some((pws) => pws && pws.userId === fromId);
    if (!senderInRoom) {
      return { error: 'You are not a member of that room.' };
    }

    // Prevent inviting a user who is already playing or spectating in this room
    const alreadyInRoom =
      (room.hostWs && room.hostWs.userId === toId) ||
      Array.from(room.players.values()).some((pws) => pws && pws.userId === toId) ||
      (room.spectators && Array.from(room.spectators).some((sws) => sws && sws.userId === toId));
    if (alreadyInRoom) {
      return { error: 'This friend is already in the room.' };
    }

    if (!this.hasRoomCapacity(room)) {
      return { error: 'This game room is no longer active.' };
    }

    // Prevent duplicate pending invites to same friend for same room
    const now = Date.now();
    for (const [id, existing] of this.invites) {
      if (existing.status === 'pending' && now <= existing.expiresAt &&
          existing.fromUserId === fromId && existing.toUserId === toId &&
          existing.roomCode === room.code) {
        return { error: 'An active invitation to this friend for this room was already sent.' };
      }
      if (now > existing.expiresAt) {
        this.cleanupInvite(id);
      }
    }

    const inviteId = crypto.randomUUID();
    const expiresAt = now + INVITE_TTL_MS;
    const inv = {
      id: inviteId,
      fromUserId: fromId,
      fromUsername: fromUser.username,
      toUserId: toId,
      roomCode: room.code,
      status: 'pending',
      createdAt: now,
      expiresAt,
      timer: setTimeout(() => {
        const current = this.invites.get(inviteId);
        if (current && current.status === 'pending') {
          current.status = 'expired';
          const payload = {
            type: 'game_invite_expired',
            inviteId,
            roomCode: current.roomCode,
            toUserId: current.toUserId,
            fromUsername: current.fromUsername
          };
          presenceService.sendToUser(current.fromUserId, payload);
          presenceService.sendToUser(current.toUserId, payload);
          this.invites.delete(inviteId);
        }
      }, INVITE_TTL_MS)
    };
    this.invites.set(inviteId, inv);

    presenceService.sendToUser(toId, {
      type: 'game_invite_received',
      inviteId,
      fromUserId: fromId,
      fromUsername: fromUser.username,
      roomCode: room.code,
      expiresAt
    });

    return {
      ok: true,
      invite: {
        inviteId,
        roomCode: room.code,
        toUserId: toId,
        expiresAt
      }
    };
  }

  respondToInvite({ inviteId, userId, username, accept, roomsMap, presenceService }) {
    const uid = String(userId);
    const inv = this.invites.get(inviteId);
    if (!inv || inv.toUserId !== uid) {
      return { error: 'Invitation not found.' };
    }
    if (inv.status !== 'pending') {
      return { error: `Invitation already ${inv.status}.` };
    }
    if (Date.now() > inv.expiresAt) {
      inv.status = 'expired';
      this.cleanupInvite(inviteId);
      presenceService.sendToUser(inv.fromUserId, {
        type: 'game_invite_expired',
        inviteId,
        roomCode: inv.roomCode
      });
      return { error: 'This invitation has expired.' };
    }

    if (!accept) {
      inv.status = 'declined';
      this.cleanupInvite(inviteId);
      presenceService.sendToUser(inv.fromUserId, {
        type: 'game_invite_declined',
        inviteId,
        roomCode: inv.roomCode,
        byUsername: username
      });
      return { ok: true, status: 'declined' };
    }

    const room = roomsMap.get(inv.roomCode);
    if (!room || !this.isRoomOpen(room)) {
      inv.status = 'expired';
      this.cleanupInvite(inviteId);
      return { error: 'The game room is no longer active.' };
    }

    const asSpectator = !this.hasFreePlayerSlot(room);

    inv.status = 'accepted';
    this.cleanupInvite(inviteId);

    presenceService.sendToUser(inv.fromUserId, {
      type: 'game_invite_accepted',
      inviteId,
      roomCode: inv.roomCode,
      byUsername: username
    });

    return {
      ok: true,
      status: 'accepted',
      roomCode: inv.roomCode,
      asSpectator
    };
  }
}

module.exports = InviteService;
