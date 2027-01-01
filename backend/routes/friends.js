const express = require('express');
const { isDbReady, usersCol, friendshipsCol, toObjectId, publicUserProfile } = require('../db/mongo');
const { requireAuth, requireAuthLight } = require('../middleware/auth');

function pairKey(a, b) {
  const s1 = String(a);
  const s2 = String(b);
  return s1 < s2 ? `${s1}:${s2}` : `${s2}:${s1}`;
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function safeRoute(fn) {
  return async function wrappedFriendRoute(req, res, next) {
    try {
      await fn(req, res, next);
    } catch (err) {
      if (err && err.code === 11000) {
        return res.status(409).json({ error: 'Friend request or relationship already exists.' });
      }
      console.error('[Friends] Route error:', err && err.message ? err.message : 'Unknown error');
      if (!res.headersSent) {
        return res.status(500).json({ error: 'Friends service error. Please try again.' });
      }
    }
  };
}

function createFriendsRouter(presenceService) {
  const router = express.Router();

  // Search users by username or Player ID (e.g. SUMO-85AC7D)
  router.get('/search', requireAuthLight, safeRoute(async (req, res) => {
    if (!isDbReady()) return res.status(503).json({ error: 'Database unavailable.' });
    const qRaw = String(req.query.q || '').trim();
    if (qRaw.length < 1) {
      return res.json({ users: [] });
    }

    const meId = String(req.user._id);
    const qLower = qRaw.toLowerCase();
    const qUpper = qRaw.toUpperCase();
    const regex = new RegExp(escapeRegex(qLower));
    const playerIdRegex = new RegExp(escapeRegex(qUpper));
    const orConditions = [
      { usernameLower: regex },
      { playerId: playerIdRegex }
    ];
    if (/^[A-F0-9]{4,6}$/.test(qUpper)) {
      orConditions.push({ playerId: new RegExp(`SUMO-${escapeRegex(qUpper)}`) });
    }
    const qOid = toObjectId(qRaw);
    if (qOid && String(qOid) !== meId) {
      orConditions.push({ _id: qOid });
    }

    const matches = await usersCol()
      .find(
        {
          $and: [
            { _id: { $ne: req.user._id } },
            { $or: orConditions }
          ]
        },
        { projection: { passwordHash: 0, hintAnswerHash: 0, email: 0 } }
      )
      .limit(20)
      .toArray();

    if (matches.length === 0) return res.json({ users: [] });

    const keys = matches.map((u) => pairKey(meId, String(u._id)));
    const rels = await friendshipsCol().find({ pairKey: { $in: keys } }).toArray();
    const relByKey = new Map(rels.map((r) => [r.pairKey, r]));

    const users = matches.map((u) => {
      const uid = String(u._id);
      const rel = relByKey.get(pairKey(meId, uid));
      let relation = 'none';
      if (rel) {
        if (rel.status === 'accepted') relation = 'friends';
        else if (rel.status === 'pending') {
          relation = rel.fromUser === meId ? 'outgoing' : 'incoming';
        }
      }
      return {
        ...publicUserProfile(u, presenceService.isOnline(uid)),
        relation,
        requestId: rel ? String(rel._id) : null
      };
    });

    return res.json({ users });
  }));

  // Get accepted friends list
  router.get('/list', requireAuthLight, safeRoute(async (req, res) => {
    if (!isDbReady()) return res.status(503).json({ error: 'Database unavailable.' });
    const meId = String(req.user._id);
    const docs = await friendshipsCol()
      .find({
        status: 'accepted',
        $or: [{ fromUser: meId }, { toUser: meId }]
      })
      .toArray();

    if (docs.length === 0) return res.json({ friends: [] });

    const friendIds = docs.map((d) => (d.fromUser === meId ? d.toUser : d.fromUser));
    const friendOids = friendIds.map(toObjectId).filter(Boolean);
    const friendUsers = await usersCol()
      .find({ _id: { $in: friendOids } }, { projection: { passwordHash: 0, hintAnswerHash: 0, email: 0 } })
      .toArray();

    const friends = friendUsers
      .map((u) => publicUserProfile(u, presenceService.isOnline(String(u._id))))
      .sort((a, b) => Number(b.online) - Number(a.online) || a.username.localeCompare(b.username));

    return res.json({ friends });
  }));

  // Get incoming and outgoing pending requests
  router.get('/requests', requireAuthLight, safeRoute(async (req, res) => {
    if (!isDbReady()) return res.status(503).json({ error: 'Database unavailable.' });
    const meId = String(req.user._id);
    const docs = await friendshipsCol()
      .find({
        status: 'pending',
        $or: [{ fromUser: meId }, { toUser: meId }]
      })
      .sort({ createdAt: -1 })
      .toArray();

    const otherIds = docs.map((d) => (d.fromUser === meId ? d.toUser : d.fromUser));
    const oids = otherIds.map(toObjectId).filter(Boolean);
    const users = oids.length
      ? await usersCol().find({ _id: { $in: oids } }, { projection: { passwordHash: 0, hintAnswerHash: 0, email: 0 } }).toArray()
      : [];
    const userMap = new Map(users.map((u) => [String(u._id), u]));

    const incoming = [];
    const outgoing = [];

    for (const d of docs) {
      const isIncoming = d.toUser === meId;
      const otherId = isIncoming ? d.fromUser : d.toUser;
      const otherUser = userMap.get(otherId);
      if (!otherUser) continue;
      const item = {
        requestId: String(d._id),
        createdAt: d.createdAt,
        user: publicUserProfile(otherUser, presenceService.isOnline(otherId))
      };
      if (isIncoming) incoming.push(item);
      else outgoing.push(item);
    }

    return res.json({ incoming, outgoing });
  }));

  // Send a friend request (needs full req.user for notification avatarImage)
  router.post('/request', requireAuth, safeRoute(async (req, res) => {
    if (!isDbReady()) return res.status(503).json({ error: 'Database unavailable.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const meId = String(req.user._id);
    const toUserIdRaw = body.toUserId ? String(body.toUserId).trim() : null;
    const playerIdRaw = body.playerId ? String(body.playerId).trim().toUpperCase() : null;
    const usernameRaw = body.username ? String(body.username).trim().toLowerCase() : null;

    let target = null;
    if (toUserIdRaw) {
      const oid = toObjectId(toUserIdRaw);
      if (!oid) return res.status(400).json({ error: 'Invalid user ID.' });
      target = await usersCol().findOne({ _id: oid }, { projection: { passwordHash: 0, hintAnswerHash: 0, email: 0 } });
    } else if (playerIdRaw) {
      target = await usersCol().findOne({ playerId: playerIdRaw }, { projection: { passwordHash: 0, hintAnswerHash: 0, email: 0 } });
    } else if (usernameRaw) {
      target = await usersCol().findOne({ usernameLower: usernameRaw }, { projection: { passwordHash: 0, hintAnswerHash: 0, email: 0 } });
    } else {
      return res.status(400).json({ error: 'Target user is required.' });
    }

    if (!target) return res.status(404).json({ error: 'User not found.' });
    const targetId = String(target._id);

    if (targetId === meId) {
      return res.status(400).json({ error: 'You cannot send a friend request to yourself.' });
    }

    const key = pairKey(meId, targetId);
    const existing = await friendshipsCol().findOne({ pairKey: key });
    if (existing) {
      if (existing.status === 'accepted') {
        return res.status(409).json({ error: 'You are already friends with this player.' });
      }
      if (existing.fromUser === meId) {
        return res.status(409).json({ error: 'Friend request already sent.' });
      }
      return res.status(409).json({ error: 'This player already sent you a friend request. Check your incoming requests!' });
    }

    const now = new Date();
    const doc = {
      pairKey: key,
      fromUser: meId,
      toUser: targetId,
      status: 'pending',
      createdAt: now,
      updatedAt: now
    };
    const result = await friendshipsCol().insertOne(doc);

    presenceService.sendToUser(targetId, {
      type: 'friend_request_received',
      requestId: String(result.insertedId),
      fromUser: publicUserProfile(req.user, true)
    });

    return res.status(201).json({
      ok: true,
      requestId: String(result.insertedId),
      toUser: publicUserProfile(target, presenceService.isOnline(targetId))
    });
  }));

  // Accept incoming friend request (needs full req.user for acceptance notification)
  router.post('/accept', requireAuth, safeRoute(async (req, res) => {
    if (!isDbReady()) return res.status(503).json({ error: 'Database unavailable.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const meId = String(req.user._id);
    const requestId = body.requestId ? String(body.requestId).trim() : null;
    const fromUserId = body.fromUserId ? String(body.fromUserId).trim() : null;

    let query = null;
    if (requestId) {
      const oid = toObjectId(requestId);
      if (!oid) return res.status(400).json({ error: 'Invalid requestId.' });
      query = { _id: oid, toUser: meId, status: 'pending' };
    } else if (fromUserId) {
      query = { pairKey: pairKey(meId, fromUserId), toUser: meId, status: 'pending' };
    } else {
      return res.status(400).json({ error: 'requestId or fromUserId is required.' });
    }

    const updated = await friendshipsCol().findOneAndUpdate(
      query,
      { $set: { status: 'accepted', updatedAt: new Date() } },
      { returnDocument: 'after' }
    );
    const doc = updated && (updated.value !== undefined ? updated.value : updated);
    if (!doc) {
      return res.status(404).json({ error: 'Pending friend request not found.' });
    }

    presenceService.sendToUser(doc.fromUser, {
      type: 'friend_request_accepted',
      friend: publicUserProfile(req.user, true)
    });
    const senderOid = toObjectId(doc.fromUser);
    const senderDoc = senderOid ? await usersCol().findOne({ _id: senderOid }, { projection: { passwordHash: 0, hintAnswerHash: 0, email: 0 } }) : null;
    if (senderDoc) {
      presenceService.sendToUser(meId, {
        type: 'friend_request_accepted',
        friend: publicUserProfile(senderDoc, presenceService.isOnline(doc.fromUser))
      });
    }

    return res.json({ ok: true });
  }));

  // Reject incoming friend request
  router.post('/reject', requireAuthLight, safeRoute(async (req, res) => {
    if (!isDbReady()) return res.status(503).json({ error: 'Database unavailable.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const meId = String(req.user._id);
    const requestId = body.requestId ? String(body.requestId).trim() : null;
    const oid = toObjectId(requestId);
    if (!oid) return res.status(400).json({ error: 'Valid requestId is required.' });

    const del = await friendshipsCol().deleteOne({ _id: oid, toUser: meId, status: 'pending' });
    if (del.deletedCount === 0) {
      return res.status(404).json({ error: 'Pending friend request not found.' });
    }
    return res.json({ ok: true });
  }));

  // Cancel outgoing friend request
  router.post('/cancel', requireAuthLight, safeRoute(async (req, res) => {
    if (!isDbReady()) return res.status(503).json({ error: 'Database unavailable.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const meId = String(req.user._id);
    const requestId = body.requestId ? String(body.requestId).trim() : null;
    const oid = toObjectId(requestId);
    if (!oid) return res.status(400).json({ error: 'Valid requestId is required.' });

    const del = await friendshipsCol().deleteOne({ _id: oid, fromUser: meId, status: 'pending' });
    if (del.deletedCount === 0) {
      return res.status(404).json({ error: 'Outgoing request not found.' });
    }
    return res.json({ ok: true });
  }));

  // Remove existing friend
  async function removeFriendHandler(req, res) {
    if (!isDbReady()) return res.status(503).json({ error: 'Database unavailable.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const meId = String(req.user._id);
    const friendId = String(req.params.friendId || body.friendId || '').trim();
    if (!toObjectId(friendId)) {
      return res.status(400).json({ error: 'Valid friendId is required.' });
    }
    const key = pairKey(meId, friendId);
    const del = await friendshipsCol().deleteOne({ pairKey: key, status: 'accepted' });
    if (del.deletedCount === 0) {
      return res.status(404).json({ error: 'Friendship not found.' });
    }
    presenceService.sendToUser(friendId, {
      type: 'friend_removed',
      userId: meId,
      username: req.user.username
    });
    return res.json({ ok: true });
  }

  router.delete('/:friendId', requireAuthLight, safeRoute(removeFriendHandler));
  router.post('/remove', requireAuthLight, safeRoute(removeFriendHandler));

  return router;
}

module.exports = createFriendsRouter;
