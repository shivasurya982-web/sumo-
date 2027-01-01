const express = require('express');
const {
  isDbReady,
  usersCol,
  friendshipsCol,
  siteStatsCol,
  WOODEN_FRAME_ID,
  WOODEN_FRAME_WINS_REQUIRED,
  claimFrameUnlockNotificationIfEligible,
  publicUserProfile,
  selfUserProfile
} = require('../db/mongo');
const { requireAuth, optionalAuth, signAuthToken, revokeToken } = require('../middleware/auth');
const { validateSecretHint } = require('./auth');
const { hashAsync } = require('../services/bcrypt-pool');

function safeProfileRoute(fn) {
  return async function wrappedProfileRoute(req, res, next) {
    try {
      await fn(req, res, next);
    } catch (err) {
      if (err && err.code === 11000) {
        return res.status(409).json({ error: 'Value already in use.' });
      }
      console.error('[Profile] Route error:', err && err.message ? err.message : 'Unknown error');
      if (!res.headersSent) {
        return res.status(500).json({ error: 'Profile service error. Please try again.' });
      }
    }
  };
}

const PASSWORD_MIN_LEN = 8;
const BCRYPT_ROUNDS = 10;

const ALLOWED_AVATARS = new Set([
  'sumo-red',
  'sumo-blue',
  'sumo-green',
  'sumo-purple',
  'sumo-pink',
  'sumo-gold',
  'sumo-cyan',
  'sumo-orange'
]);

const AVATAR_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const MAX_AVATAR_IMAGE_LEN = 120000;

const ALLOWED_FRAMES = new Set(['', WOODEN_FRAME_ID]);

function syncAvatarToPresenceAndRooms(uid, profile, presenceService, roomsMap) {
  if (presenceService) {
    const socks = presenceService.userSockets.get(uid);
    if (socks) {
      for (const s of socks) {
        s.avatar = profile.avatar;
        s.avatarImage = profile.avatarImage || '';
        s.equippedFrame = profile.equippedFrame || '';
      }
    }
    presenceService.sendToUser(uid, { type: 'profile_updated', profile });
  }

  if (roomsMap) {
    for (const [, room] of roomsMap) {
      let changed = false;
      if (room.hostUserId === uid) {
        room.hostAvatar = profile.avatar;
        room.hostAvatarImage = profile.avatarImage || '';
        room.hostFrame = profile.equippedFrame || '';
        changed = true;
      }
      for (const [, pws] of room.players) {
        if (pws && pws.userId === uid) changed = true;
      }
      if (changed) {
        const playerAvatars = Array.from({ length: room.maxPlayers }, (_, idx) => {
          const pws = room.players.get(idx);
          if (pws) return { username: room.playerNames[idx] || pws.username || `P${idx + 1}`, avatar: pws.avatar || 'sumo-red', avatarImage: pws.avatarImage || '', equippedFrame: pws.equippedFrame || '' };
          if (room.hostSlot === idx) return { username: room.playerNames[idx] || room.hostUsername || 'Host', avatar: room.hostAvatar || 'sumo-red', avatarImage: room.hostAvatarImage || '', equippedFrame: room.hostFrame || '' };
          return null;
        });
        const payload = JSON.stringify({
          type: 'room_players_update',
          playerNames: room.playerNames,
          playerAvatars,
          connectedSlots: Array.from(room.players.keys())
        });
        if (room.hostWs && room.hostWs.readyState === room.hostWs.OPEN) room.hostWs.send(payload);
        for (const [, pws] of room.players) {
          if (pws && pws.readyState === pws.OPEN) pws.send(payload);
        }
      }
    }
  }
}

function validateUsername(username) {
  return /^[a-zA-Z0-9_-]{3,20}$/.test(username);
}

function createProfileRouter(presenceService, roomsMap) {
  const router = express.Router();

  router.get('/me', requireAuth, (req, res) => {
    const online = presenceService ? presenceService.isOnline(String(req.user._id)) : false;
    return res.json({ profile: selfUserProfile(req.user, online) });
  });

  router.patch('/avatar', requireAuth, safeProfileRoute(async (req, res) => {
    if (!isDbReady()) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const updates = {};
    if (body.avatar !== undefined) {
      const avatar = String(body.avatar || '').trim();
      if (!ALLOWED_AVATARS.has(avatar)) {
        return res.status(400).json({ error: 'Invalid avatar choice.' });
      }
      updates.avatar = avatar;
    }
    if (body.avatarImage !== undefined) {
      const img = String(body.avatarImage || '').trim();
      if (img !== '') {
        if (img.length > MAX_AVATAR_IMAGE_LEN || !AVATAR_DATA_URL_RE.test(img)) {
          return res.status(400).json({ error: 'Avatar image must be a valid resized PNG/JPG/WebP/GIF image under 90KB.' });
        }
      }
      updates.avatarImage = img;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: 'Nothing to update.' });
    }

    const result = await usersCol().findOneAndUpdate(
      { _id: req.user._id },
      { $set: updates },
      { returnDocument: 'after', projection: { passwordHash: 0, hintAnswerHash: 0, email: 0 } }
    );
    const updated = (result && result.value !== undefined) ? result.value : result;
    const online = presenceService ? presenceService.isOnline(String(req.user._id)) : false;
    const profile = selfUserProfile(updated || { ...req.user, ...updates }, online);
    syncAvatarToPresenceAndRooms(String(req.user._id), profile, presenceService, roomsMap);

    return res.json({ profile });
  }));

  router.patch('/frame', requireAuth, safeProfileRoute(async (req, res) => {
    if (!isDbReady()) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const requestedRaw = (body.frame !== undefined ? body.frame : body.equippedFrame);
    const frame = String(requestedRaw || '').trim();
    if (!ALLOWED_FRAMES.has(frame)) {
      return res.status(400).json({ error: 'Invalid profile frame.' });
    }

    const currentWins = Math.max(0, Number(req.user.gamesWon || 0));
    if (frame === WOODEN_FRAME_ID && currentWins < WOODEN_FRAME_WINS_REQUIRED) {
      return res.status(403).json({
        error: `Win ${WOODEN_FRAME_WINS_REQUIRED} games total to unlock this frame (${currentWins}/${WOODEN_FRAME_WINS_REQUIRED} wins).`
      });
    }

    const uid = String(req.user._id);
    const result = await usersCol().findOneAndUpdate(
      { _id: req.user._id },
      { $set: { equippedFrame: frame } },
      { returnDocument: 'after', projection: { passwordHash: 0, hintAnswerHash: 0, email: 0 } }
    );
    const updated = (result && result.value !== undefined) ? result.value : { ...req.user, equippedFrame: frame };
    const online = presenceService ? presenceService.isOnline(uid) : false;
    const profile = selfUserProfile(updated, online);

    syncAvatarToPresenceAndRooms(uid, profile, presenceService, roomsMap);
    return res.json({ ok: true, profile });
  }));

  router.patch('/username', requireAuth, safeProfileRoute(async (req, res) => {
    if (!isDbReady()) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const username = String(body.username || '').trim();
    if (!validateUsername(username)) {
      return res.status(400).json({ error: 'Username must be 3-20 characters (letters, numbers, _ or -).' });
    }
    const usernameLower = username.toLowerCase();
    const dup = await usersCol().findOne({
      usernameLower,
      _id: { $ne: req.user._id }
    });
    if (dup) {
      return res.status(409).json({ error: 'That username is already taken.' });
    }

    const uid = String(req.user._id);
    const result = await usersCol().findOneAndUpdate(
      { _id: req.user._id },
      { $set: { username, usernameLower } },
      { returnDocument: 'after', projection: { passwordHash: 0, hintAnswerHash: 0, email: 0 } }
    );
    const updated = (result && result.value !== undefined) ? result.value : (result || { ...req.user, username, usernameLower });
    const online = presenceService ? presenceService.isOnline(uid) : false;
    const profile = selfUserProfile(updated, online);
    const { token } = signAuthToken(updated);

    if (presenceService) {
      const socks = presenceService.userSockets.get(uid);
      if (socks) {
        for (const s of socks) s.username = username;
      }
      presenceService.sendToUser(uid, { type: 'profile_updated', profile });
    }

    if (roomsMap) {
      for (const [, room] of roomsMap) {
        let changed = false;
        if (room.hostWs && room.hostWs.userId === uid && room.hostPlaysAsP1 && !room.players.has(0)) {
          room.playerNames[0] = username;
          changed = true;
        }
        for (const [slotIdx, slotUid] of room.playerUserIds) {
          if (slotUid === uid) {
            room.playerNames[slotIdx] = username;
            changed = true;
          }
        }
        if (changed) {
          const payload = JSON.stringify({
            type: 'room_players_update',
            playerNames: room.playerNames,
            connectedSlots: Array.from(room.players.keys())
          });
          if (room.hostWs && room.hostWs.readyState === room.hostWs.OPEN) room.hostWs.send(payload);
          for (const [, pws] of room.players) {
            if (pws && pws.readyState === pws.OPEN) pws.send(payload);
          }
        }
      }
    }

    return res.json({ token, profile });
  }));

  router.patch('/password', requireAuth, async (req, res) => {
    if (!isDbReady()) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }
    try {
      const newPassword = String(req.body.newPassword || '');
      const confirmPassword = String(req.body.confirmPassword || '');

      if (!newPassword) {
        return res.status(400).json({ error: 'New password is required.' });
      }
      if (newPassword.length < PASSWORD_MIN_LEN) {
        return res.status(400).json({ error: `New password must be at least ${PASSWORD_MIN_LEN} characters.` });
      }
      if (newPassword !== confirmPassword) {
        return res.status(400).json({ error: 'New passwords do not match.' });
      }

      const newHash = await hashAsync(newPassword, BCRYPT_ROUNDS);
      const now = new Date();
      const result = await usersCol().findOneAndUpdate(
        { _id: req.user._id },
        { $set: { passwordHash: newHash, passwordUpdatedAt: now }, $inc: { tokenVersion: 1 } },
        { returnDocument: 'after', projection: { passwordHash: 0, hintAnswerHash: 0, email: 0 } }
      );
      const updated = (result && result.value !== undefined) ? result.value : result;
      if (!updated) {
        return res.status(404).json({ error: 'Account not found.' });
      }
      const uid = String(req.user._id);
      const online = presenceService ? presenceService.isOnline(uid) : false;
      const profile = selfUserProfile(updated, online);
      const { token } = signAuthToken(updated);

      if (presenceService && typeof presenceService.revokeSessionsForUser === 'function') {
        const keepJti = req.authDecoded && req.authDecoded.jti ? String(req.authDecoded.jti) : null;
        await presenceService.revokeSessionsForUser(
          uid,
          keepJti,
          'Password changed on another device. Please sign in again.'
        );
      }

      return res.json({
        ok: true,
        token,
        profile,
        message: 'Password updated. Other sessions have been signed out.'
      });
    } catch (err) {
      console.error('[Profile] Password update error:', err && err.message ? err.message : 'Unknown error');
      return res.status(500).json({ error: 'Could not update password.' });
    }
  });

  router.patch('/hint', requireAuth, async (req, res) => {
    if (!isDbReady()) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }
    try {
      const rawHint = req.body.hint !== undefined
        ? req.body.hint
        : (req.body.secretHint !== undefined ? req.body.secretHint : req.body.hintAnswer);

      const hintCheck = validateSecretHint(
        rawHint,
        '',
        req.user.usernameLower || String(req.user.username || '').toLowerCase()
      );
      if (hintCheck.error) {
        return res.status(400).json({ error: hintCheck.error });
      }

      const hintAnswerHash = await hashAsync(hintCheck.normalizedHint, BCRYPT_ROUNDS);
      const result = await usersCol().findOneAndUpdate(
        { _id: req.user._id },
        {
          $set: { hintAnswerHash, hasHint: true, hintUpdatedAt: new Date() },
          $unset: { hintQuestion: '' }
        },
        { returnDocument: 'after', projection: { passwordHash: 0, hintAnswerHash: 0, email: 0 } }
      );
      const updated = (result && result.value !== undefined) ? result.value : result;
      const uid = String(req.user._id);
      const online = presenceService ? presenceService.isOnline(uid) : false;
      const profile = selfUserProfile(updated || { ...req.user, hasHint: true }, online);

      if (presenceService) {
        presenceService.sendToUser(uid, { type: 'profile_updated', profile });
      }

      return res.json({
        ok: true,
        profile,
        message: 'Recovery hint saved!'
      });
    } catch (err) {
      console.error('[Profile] Hint update error:', err && err.message ? err.message : 'Unknown error');
      return res.status(500).json({ error: 'Could not save recovery hint.' });
    }
  });

  router.post('/record-local-match', requireAuth, safeProfileRoute(async (req, res) => {
    if (!isDbReady()) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const won = !!body.won;
    const tie = !!body.tie;
    const inc = { gamesPlayed: 1 };
    if (!tie) {
      if (won) inc.gamesWon = 1;
      else inc.gamesLost = 1;
    }

    const uid = String(req.user._id);
    const now = new Date();
    const result = await usersCol().findOneAndUpdate(
      { _id: req.user._id },
      { $inc: inc, $set: { lastPlayedAt: now, lastSeen: now } },
      { returnDocument: 'after', projection: { passwordHash: 0, hintAnswerHash: 0, email: 0 } }
    );
    siteStatsCol().updateOne(
      { _id: 'global' },
      { $inc: { matchesPlayed: 1 }, $set: { updatedAt: now } },
      { upsert: true }
    ).catch(() => {});
    const updated = (result && result.value !== undefined) ? result.value : result;
    const justUnlockedFrame = updated ? await claimFrameUnlockNotificationIfEligible(updated) : null;
    const online = presenceService ? presenceService.isOnline(uid) : false;
    const profile = selfUserProfile(updated, online);

    if (presenceService && profile) {
      presenceService.sendToUser(uid, {
        type: 'profile_updated',
        profile,
        ...(justUnlockedFrame ? { justUnlockedFrame } : {})
      });
    }

    return res.json({
      profile,
      ...(justUnlockedFrame ? { justUnlockedFrame } : {})
    });
  }));

  router.delete('/me', requireAuth, safeProfileRoute(async (req, res) => {
    if (!isDbReady()) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }
    const uid = String(req.user._id);
    const username = req.user.username;

    if (presenceService) {
      await presenceService.notifyFriendsPresence(uid, username, false);
      const socks = presenceService.userSockets.get(uid);
      if (socks) {
        const snapshot = Array.from(socks);
        for (const sock of snapshot) {
          try {
            if (sock.readyState === sock.OPEN) {
              sock.send(JSON.stringify({ type: 'account_deleted' }));
            }
          } catch {}
          await presenceService.detachSocket(sock);
        }
      }
    }

    await friendshipsCol().deleteMany({ $or: [{ fromUser: uid }, { toUser: uid }] });
    await usersCol().deleteOne({ _id: req.user._id });
    if (req.authToken) {
      await revokeToken(req.authToken);
    }

    return res.json({ ok: true });
  }));

  router.get('/:username', optionalAuth, safeProfileRoute(async (req, res) => {
    if (!isDbReady()) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }
    const usernameLower = String(req.params.username || '').trim().toLowerCase();
    if (!usernameLower) {
      return res.status(400).json({ error: 'Username is required.' });
    }
    const user = await usersCol().findOne({ usernameLower }, { projection: { passwordHash: 0, hintAnswerHash: 0, email: 0 } });
    if (!user) {
      return res.status(404).json({ error: 'Player not found.' });
    }
    const online = presenceService ? presenceService.isOnline(String(user._id)) : false;
    return res.json({ profile: publicUserProfile(user, online) });
  }));

  return router;
}

module.exports = createProfileRouter;
