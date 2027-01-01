const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { compareAsync } = require('../services/bcrypt-pool');
const {
  isDbReady,
  waitForDbReady,
  usersCol,
  friendshipsCol,
  passwordResetsCol,
  siteStatsCol,
  pwaEventsCol,
  adminLogsCol,
  toObjectId
} = require('../db/mongo');
const {
  getConfiguredAdminEmail,
  isConfiguredAdminUser,
  signAdminToken,
  revokeToken,
  requireAdmin
} = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');

const RESET_LINK_TTL_MS = 15 * 60 * 1000;
const DUMMY_ADMIN_HASH = bcrypt.hashSync('sumo_party_admin_dummy_compare_value_!@#987', 10);

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sha256Hex(val) {
  return crypto.createHash('sha256').update(String(val || '')).digest('hex');
}

function getPlayingSets(roomsMap) {
  const playingUserIds = new Set();
  const playingGuestSockets = new Set();
  if (!roomsMap) return { playingUserIds, playingCount: 0 };

  for (const [, room] of roomsMap) {
    if (!room || room.matchStatus !== 'playing') continue;

    if (room.hostSlot !== null && room.hostSlot >= 0) {
      const hostUid = room.hostUserId
        ? String(room.hostUserId)
        : (room.hostWs && room.hostWs.userId ? String(room.hostWs.userId) : '');
      const hostOpen = Boolean(room.hostWs && room.hostWs.readyState === room.hostWs.OPEN);
      if (hostOpen) {
        if (hostUid) playingUserIds.add(hostUid);
        else playingGuestSockets.add(room.hostWs);
      }
    }

    if (room.players) {
      for (const [slotIdx, pws] of room.players) {
        if (!pws || pws.readyState !== pws.OPEN) continue;
        const uid = pws.userId
          ? String(pws.userId)
          : (room.playerUserIds && room.playerUserIds.get(slotIdx) ? String(room.playerUserIds.get(slotIdx)) : '');
        if (uid) {
          playingUserIds.add(uid);
        } else {
          playingGuestSockets.add(pws);
        }
      }
    }
  }
  return {
    playingUserIds,
    playingCount: playingUserIds.size + playingGuestSockets.size
  };
}

function getOnlineUserCount(presenceService) {
  if (!presenceService || !presenceService.userSockets) return 0;
  let onlineCount = 0;
  for (const [, sockSet] of presenceService.userSockets) {
    if (!sockSet || sockSet.size === 0) continue;
    for (const sock of sockSet) {
      if (sock && sock.readyState === sock.OPEN) {
        onlineCount += 1;
        break;
      }
    }
  }
  return onlineCount;
}

function getStartOfTodayIndia() {
  // India Standard Time (Asia/Kolkata) is fixed at UTC+05:30 with no daylight saving time
  const IST_OFFSET_MS = 330 * 60 * 1000;
  const istShifted = new Date(Date.now() + IST_OFFSET_MS);
  return new Date(
    Date.UTC(istShifted.getUTCFullYear(), istShifted.getUTCMonth(), istShifted.getUTCDate()) - IST_OFFSET_MS
  );
}

async function logAdminAction(adminUser, action, targetUser, details, req) {
  try {
    await adminLogsCol().insertOne({
      adminId: adminUser ? String(adminUser._id) : null,
      adminEmail: adminUser ? adminUser.email : null,
      action,
      targetUserId: targetUser ? String(targetUser._id || targetUser.id || '') : null,
      targetUsername: targetUser ? String(targetUser.username || '') : null,
      details: details ? String(details) : '',
      ip: String((req && req.ip) || ''),
      createdAt: new Date()
    });
  } catch {
    // Audit write best-effort
  }
}

function createAdminRouter(presenceService, roomsMap, wss, evictUserFromRooms) {
  const router = express.Router();

  const adminLoginLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 6,
    message: 'Too many attempts. Please try again later.'
  });

  // Admin Login — returns 404 "Not found." for non-admin / bad credentials so admin portal stays cloaked
  router.post('/login', adminLoginLimiter, async (req, res) => {
    if (!isDbReady()) await waitForDbReady(3500);
    if (!isDbReady()) {
      return res.status(404).json({ error: 'Not found.' });
    }
    try {
      const adminEmail = getConfiguredAdminEmail();
      if (!adminEmail) {
        return res.status(404).json({ error: 'Not found.' });
      }
      const rawId = String(req.body.identifier || req.body.email || '').replace(/\s+/g, '').toLowerCase();
      const password = String(req.body.password || '');
      if (!rawId || !password) {
        return res.status(404).json({ error: 'Not found.' });
      }

      const user = await usersCol().findOne({ email: adminEmail }, { projection: { hintAnswerHash: 0 } });
      const idMatches = user && (rawId === adminEmail || rawId === String(user.usernameLower || '').toLowerCase());
      if (!user || !idMatches || user.role !== 'admin' || user.suspended === true) {
        await compareAsync(password, DUMMY_ADMIN_HASH);
        return res.status(404).json({ error: 'Not found.' });
      }

      const pwOk = await compareAsync(password, user.passwordHash);
      if (!pwOk) {
        return res.status(404).json({ error: 'Not found.' });
      }

      const { token, expiresInSec } = signAdminToken(user);
      await logAdminAction(user, 'admin_login', null, 'Admin session started', req);
      return res.json({
        token,
        expiresInSec,
        admin: {
          id: String(user._id),
          username: user.username,
          email: user.email
        }
      });
    } catch {
      return res.status(404).json({ error: 'Not found.' });
    }
  });

  // Protect EVERY subsequent /api/admin/* route strictly on the server
  router.use(requireAdmin);

  router.post('/logout', async (req, res) => {
    if (req.adminToken) {
      await revokeToken(req.adminToken);
    }
    await logAdminAction(req.adminUser, 'admin_logout', null, 'Admin signed out', req);
    return res.json({ ok: true });
  });

  router.get('/overview', async (req, res) => {
    try {
      const startOfToday = getStartOfTodayIndia();
      const { playingCount } = getPlayingSets(roomsMap);
      const onlineCount = getOnlineUserCount(presenceService);

      const [totalUsers, newUsersToday, statsDoc, appInstalls] = await Promise.all([
        usersCol().countDocuments({}),
        usersCol().countDocuments({ createdAt: { $gte: startOfToday } }),
        siteStatsCol().findOne({ _id: 'global' }),
        pwaEventsCol().countDocuments({ $or: [{ installed: true }, { launchedStandalone: true }] })
      ]);

      return res.json({
        totalUsers,
        onlineNow: onlineCount,
        playingNow: playingCount,
        newUsersToday,
        matchesPlayed: (statsDoc && Number(statsDoc.matchesPlayed)) || 0,
        appInstalls: appInstalls || 0,
        estimatedAppInstalls: appInstalls || 0
      });
    } catch (err) {
      console.error('[Admin] Overview error:', err && err.message ? err.message : err);
      return res.status(500).json({ error: 'Could not load overview.' });
    }
  });

  router.get('/users', async (req, res) => {
    try {
      const searchRaw = String(req.query.search || '').trim();
      const filter = String(req.query.filter || 'all').trim();
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));

      const adminEmail = getConfiguredAdminEmail();
      const { playingUserIds } = getPlayingSets(roomsMap);
      const onlineIdList = presenceService ? Array.from(presenceService.userSockets.keys()) : [];
      const onlineOids = onlineIdList.map(toObjectId).filter(Boolean);
      const playingOids = Array.from(playingUserIds).map(toObjectId).filter(Boolean);

      const conditions = [];
      if (searchRaw) {
        const re = new RegExp(escapeRegex(searchRaw), 'i');
        conditions.push({
          $or: [
            { username: re },
            { email: re },
            { playerId: re }
          ]
        });
      }

      if (filter === 'online') {
        conditions.push({ _id: { $in: onlineOids } });
      } else if (filter === 'playing') {
        conditions.push({ _id: { $in: playingOids } });
      } else if (filter === 'suspended') {
        conditions.push({ suspended: true });
      } else if (filter === 'active') {
        conditions.push({ suspended: { $ne: true } });
      } else if (filter === 'with_hint') {
        conditions.push({
          $or: [
            { hasHint: true },
            { hintAnswerHash: { $exists: true, $ne: '' } }
          ]
        });
      } else if (filter === 'no_hint') {
        conditions.push({
          hasHint: { $ne: true },
          $or: [
            { hintAnswerHash: { $exists: false } },
            { hintAnswerHash: '' },
            { hintAnswerHash: null }
          ]
        });
      }

      const matchQuery = conditions.length > 1 ? { $and: conditions } : (conditions[0] || {});

      const [total, docs] = await Promise.all([
        usersCol().countDocuments(matchQuery),
        usersCol().aggregate([
          { $match: matchQuery },
          { $sort: { createdAt: -1 } },
          { $skip: (page - 1) * limit },
          { $limit: limit },
          {
            $addFields: {
              hasHintComputed: {
                $or: [
                  { $eq: ['$hasHint', true] },
                  { $gt: [{ $strLenCP: { $ifNull: ['$hintAnswerHash', ''] } }, 0] }
                ]
              }
            }
          },
          {
            $project: {
              passwordHash: 0,
              hintAnswerHash: 0,
              hintQuestion: 0,
              avatarImage: 0
            }
          }
        ]).toArray()
      ]);

      const users = docs.map((u) => {
        const uid = String(u._id);
        return {
          id: uid,
          username: u.username,
          playerId: u.playerId,
          email: u.email,
          joinedAt: u.createdAt || null,
          lastSeen: u.lastSeen || u.createdAt || null,
          lastPlayedAt: u.lastPlayedAt || null,
          online: presenceService ? presenceService.isOnline(uid) : false,
          playing: playingUserIds.has(uid),
          gamesPlayed: u.gamesPlayed || 0,
          gamesWon: u.gamesWon || 0,
          gamesLost: u.gamesLost || 0,
          status: u.suspended === true ? 'suspended' : 'active',
          hasHint: Boolean(u.hasHintComputed),
          isMainAdmin: Boolean(adminEmail && u.role === 'admin' && String(u.email || '').toLowerCase() === adminEmail)
        };
      });

      return res.json({
        users,
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit))
      });
    } catch (err) {
      console.error('[Admin] User list error:', err && err.message ? err.message : err);
      return res.status(500).json({ error: 'Could not load users.' });
    }
  });

  router.get('/users/:id', async (req, res) => {
    try {
      const oid = toObjectId(req.params.id);
      if (!oid) return res.status(400).json({ error: 'Invalid user ID.' });

      const adminEmail = getConfiguredAdminEmail();
      const { playingUserIds } = getPlayingSets(roomsMap);
      const docs = await usersCol().aggregate([
        { $match: { _id: oid } },
        { $limit: 1 },
        {
          $addFields: {
            hasHintComputed: {
              $or: [
                { $eq: ['$hasHint', true] },
                { $gt: [{ $strLenCP: { $ifNull: ['$hintAnswerHash', ''] } }, 0] }
              ]
            }
          }
        },
        { $project: { passwordHash: 0, hintAnswerHash: 0, hintQuestion: 0, avatarImage: 0 } }
      ]).toArray();
      const u = docs[0];
      if (!u) return res.status(404).json({ error: 'User not found.' });

      const uid = String(u._id);
      const played = u.gamesPlayed || 0;
      const won = u.gamesWon || 0;
      const lost = u.gamesLost || 0;
      const friendsCount = await friendshipsCol().countDocuments({
        status: 'accepted',
        $or: [{ fromUser: uid }, { toUser: uid }]
      });

      return res.json({
        user: {
          id: uid,
          username: u.username,
          playerId: u.playerId,
          email: u.email,
          avatar: u.avatar || 'sumo-red',
          joinedAt: u.createdAt || null,
          lastSeen: u.lastSeen || u.createdAt || null,
          lastPlayedAt: u.lastPlayedAt || null,
          online: presenceService ? presenceService.isOnline(uid) : false,
          playing: playingUserIds.has(uid),
          gamesPlayed: played,
          gamesWon: won,
          gamesLost: lost,
          winPercentage: played > 0 ? Math.round((won / played) * 100) : 0,
          friendsCount,
          status: u.suspended === true ? 'suspended' : 'active',
          suspendedAt: u.suspended === true ? (u.suspendedAt || null) : null,
          hasHint: Boolean(u.hasHintComputed),
          isMainAdmin: Boolean(adminEmail && u.role === 'admin' && String(u.email || '').toLowerCase() === adminEmail)
        }
      });
    } catch {
      return res.status(500).json({ error: 'Could not load user details.' });
    }
  });

  router.post('/users/:id/reset-link', async (req, res) => {
    try {
      const oid = toObjectId(req.params.id);
      if (!oid) return res.status(400).json({ error: 'Invalid user ID.' });

      const target = await usersCol().findOne({ _id: oid }, { projection: { _id: 1, username: 1, suspended: 1 } });
      if (!target) return res.status(404).json({ error: 'User not found.' });
      if (target.suspended === true) {
        return res.status(400).json({ error: 'Unsuspend the user before issuing a reset link.' });
      }

      const resetToken = crypto.randomBytes(32).toString('hex');
      const now = new Date();
      const expiresAt = new Date(Date.now() + RESET_LINK_TTL_MS);

      await passwordResetsCol().insertOne({
        tokenHash: sha256Hex(resetToken),
        userId: String(target._id),
        used: false,
        issuedByAdmin: String(req.adminUser._id),
        createdAt: now,
        expiresAt
      });

      await logAdminAction(req.adminUser, 'create_reset_link', target, 'Issued 15m one-time reset link', req);
      return res.json({
        ok: true,
        resetPath: `/social?resetToken=${encodeURIComponent(resetToken)}`,
        resetToken,
        expiresAt
      });
    } catch {
      return res.status(500).json({ error: 'Could not create reset link.' });
    }
  });

  router.post('/users/:id/clear-hint', async (req, res) => {
    try {
      const oid = toObjectId(req.params.id);
      if (!oid) return res.status(400).json({ error: 'Invalid user ID.' });

      const result = await usersCol().findOneAndUpdate(
        { _id: oid },
        { $set: { hasHint: false }, $unset: { hintAnswerHash: '', hintQuestion: '' } },
        { returnDocument: 'after', projection: { _id: 1, username: 1 } }
      );
      const target = (result && result.value !== undefined) ? result.value : result;
      if (!target) return res.status(404).json({ error: 'User not found.' });

      await logAdminAction(req.adminUser, 'clear_hint', target, 'Cleared user recovery hint', req);
      return res.json({ ok: true });
    } catch {
      return res.status(500).json({ error: 'Could not clear hint.' });
    }
  });

  router.post('/users/:id/suspend', async (req, res) => {
    try {
      const oid = toObjectId(req.params.id);
      if (!oid) return res.status(400).json({ error: 'Invalid user ID.' });

      const target = await usersCol().findOne({ _id: oid }, { projection: { _id: 1, username: 1, email: 1, role: 1 } });
      if (!target) return res.status(404).json({ error: 'User not found.' });
      if (isConfiguredAdminUser(target)) {
        return res.status(400).json({ error: 'The main admin account cannot be suspended or deleted.' });
      }

      await usersCol().updateOne(
        { _id: oid },
        { $set: { suspended: true, suspendedAt: new Date() }, $inc: { tokenVersion: 1 } }
      );

      const uid = String(target._id);
      if (typeof evictUserFromRooms === 'function') {
        await evictUserFromRooms(uid, 'Your account has been suspended.');
      }
      if (presenceService && typeof presenceService.revokeSessionsForUser === 'function') {
        await presenceService.revokeSessionsForUser(uid, null, 'Your account has been suspended.');
      }

      await logAdminAction(req.adminUser, 'suspend_user', target, 'Suspended account and revoked sessions', req);
      return res.json({ ok: true });
    } catch {
      return res.status(500).json({ error: 'Could not suspend user.' });
    }
  });

  router.post('/users/:id/unsuspend', async (req, res) => {
    try {
      const oid = toObjectId(req.params.id);
      if (!oid) return res.status(400).json({ error: 'Invalid user ID.' });

      const result = await usersCol().findOneAndUpdate(
        { _id: oid },
        { $set: { suspended: false }, $unset: { suspendedAt: '' } },
        { returnDocument: 'after', projection: { _id: 1, username: 1 } }
      );
      const target = (result && result.value !== undefined) ? result.value : result;
      if (!target) return res.status(404).json({ error: 'User not found.' });

      await logAdminAction(req.adminUser, 'unsuspend_user', target, 'Unsuspended account', req);
      return res.json({ ok: true });
    } catch {
      return res.status(500).json({ error: 'Could not unsuspend user.' });
    }
  });

  router.delete('/users/:id', async (req, res) => {
    try {
      const oid = toObjectId(req.params.id);
      if (!oid) return res.status(400).json({ error: 'Invalid user ID.' });

      const target = await usersCol().findOne({ _id: oid }, { projection: { _id: 1, username: 1, email: 1, role: 1 } });
      if (!target) return res.status(404).json({ error: 'User not found.' });
      if (isConfiguredAdminUser(target)) {
        return res.status(400).json({ error: 'The main admin account cannot be suspended or deleted.' });
      }

      const confirmUsername = String((req.body && req.body.confirmUsername) || '').trim();
      if (confirmUsername !== target.username) {
        return res.status(400).json({ error: 'Type the exact username to confirm deletion.' });
      }

      const uid = String(target._id);
      if (typeof evictUserFromRooms === 'function') {
        await evictUserFromRooms(uid, 'Your account has been removed.');
      }
      if (presenceService && typeof presenceService.revokeSessionsForUser === 'function') {
        await presenceService.revokeSessionsForUser(uid, null, 'Your account has been removed.');
      }

      await Promise.all([
        friendshipsCol().deleteMany({ $or: [{ fromUser: uid }, { toUser: uid }] }),
        passwordResetsCol().deleteMany({ userId: uid }),
        usersCol().deleteOne({ _id: oid })
      ]);

      await logAdminAction(req.adminUser, 'delete_user', target, 'Deleted account and related records', req);
      return res.json({ ok: true });
    } catch {
      return res.status(500).json({ error: 'Could not delete user.' });
    }
  });

  router.get('/logs', async (req, res) => {
    try {
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 40));
      const docs = await adminLogsCol()
        .find({})
        .sort({ createdAt: -1 })
        .limit(limit)
        .toArray();
      return res.json({
        logs: docs.map((l) => ({
          id: String(l._id),
          action: l.action,
          targetUsername: l.targetUsername || '—',
          details: l.details || '',
          createdAt: l.createdAt
        }))
      });
    } catch {
      return res.status(500).json({ error: 'Could not load admin logs.' });
    }
  });

  router.delete('/logs/:id', async (req, res) => {
    try {
      const oid = toObjectId(req.params.id);
      if (!oid) return res.status(400).json({ error: 'Invalid log ID.' });
      const del = await adminLogsCol().deleteOne({ _id: oid });
      if (!del || del.deletedCount === 0) {
        return res.status(404).json({ error: 'Log entry not found.' });
      }
      return res.json({ ok: true });
    } catch {
      return res.status(500).json({ error: 'Could not delete log entry.' });
    }
  });

  router.delete('/logs', async (req, res) => {
    try {
      const del = await adminLogsCol().deleteMany({});
      const deletedCount = del ? del.deletedCount : 0;
      const clearedAt = new Date();
      const stamp = clearedAt.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
      await logAdminAction(
        req.adminUser,
        'clear_logs',
        null,
        `Admin log history cleared (${deletedCount} removed) at ${stamp}`,
        req
      );
      return res.json({ ok: true, deletedCount });
    } catch {
      return res.status(500).json({ error: 'Could not clear admin logs.' });
    }
  });

  return router;
}

module.exports = createAdminRouter;
