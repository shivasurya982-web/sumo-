const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { isDbReady, waitForDbReady, usersCol, publicUserProfile } = require('../db/mongo');
const { signAuthToken, revokeToken, extractBearerToken, requireAuth } = require('../middleware/auth');

function createAuthRouter(presenceService) {
  const router = express.Router();

  function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
  }

  function validateEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  function validateUsername(username) {
    return /^[a-zA-Z0-9_-]{3,20}$/.test(username);
  }

  function generatePlayerId() {
    return 'SUMO-' + crypto.randomBytes(3).toString('hex').toUpperCase();
  }

  router.post('/register', async (req, res) => {
    if (!isDbReady()) await waitForDbReady(3500);
    if (!isDbReady()) {
      return res.status(503).json({ error: 'Database unavailable. Try again shortly.' });
    }
    try {
      const username = String(req.body.username || '').trim();
      const email = normalizeEmail(req.body.email);
      const password = String(req.body.password || '');
      const confirmPassword = String(req.body.confirmPassword || '');

      if (!validateUsername(username)) {
        return res.status(400).json({ error: 'Username must be 3-20 characters (letters, numbers, _ or -).' });
      }
      if (!validateEmail(email)) {
        return res.status(400).json({ error: 'Enter a valid email address.' });
      }
      if (password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters.' });
      }
      if (password !== confirmPassword) {
        return res.status(400).json({ error: 'Passwords do not match.' });
      }

      const usernameLower = username.toLowerCase();
      const col = usersCol();

      const existing = await col.findOne({
        $or: [{ usernameLower }, { email }]
      });
      if (existing) {
        if (existing.usernameLower === usernameLower) {
          return res.status(409).json({ error: 'That username is already taken.' });
        }
        return res.status(409).json({ error: 'An account with that email already exists.' });
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const now = new Date();
      let playerId = generatePlayerId();
      while (await col.findOne({ playerId })) {
        playerId = generatePlayerId();
      }

      const doc = {
        username,
        usernameLower,
        email,
        passwordHash,
        playerId,
        avatar: 'sumo-red',
        createdAt: now,
        lastSeen: now,
        gamesPlayed: 0,
        gamesWon: 0,
        gamesLost: 0
      };

      const result = await col.insertOne(doc);
      doc._id = result.insertedId;

      const { token } = signAuthToken(doc);
      return res.status(201).json({
        token,
        user: publicUserProfile(doc, true)
      });
    } catch (err) {
      if (err && err.code === 11000) {
        return res.status(409).json({ error: 'Username or email already exists.' });
      }
      console.error('[Auth] Register error:', err);
      return res.status(500).json({ error: 'Registration failed.' });
    }
  });

  router.post('/login', async (req, res) => {
    if (!isDbReady()) await waitForDbReady(3500);
    if (!isDbReady()) {
      return res.status(503).json({ error: 'Database unavailable. Try again shortly.' });
    }
    try {
      const identifierRaw = String(req.body.identifier || req.body.email || req.body.username || '').trim();
      const password = String(req.body.password || '');

      if (!identifierRaw || !password) {
        return res.status(400).json({ error: 'Email/username and password are required.' });
      }

      const identifierLower = identifierRaw.toLowerCase();
      const col = usersCol();
      const user = await col.findOne(
        identifierLower.includes('@')
          ? { email: identifierLower }
          : { usernameLower: identifierLower }
      );

      if (!user) {
        return res.status(401).json({ error: 'Invalid credentials.' });
      }

      const ok = await bcrypt.compare(password, user.passwordHash);
      if (!ok) {
        return res.status(401).json({ error: 'Invalid credentials.' });
      }

      await col.updateOne({ _id: user._id }, { $set: { lastSeen: new Date() } });
      const { token } = signAuthToken(user);
      const online = presenceService ? presenceService.isOnline(String(user._id)) : true;
      return res.json({
        token,
        user: publicUserProfile(user, online)
      });
    } catch (err) {
      console.error('[Auth] Login error:', err);
      return res.status(500).json({ error: 'Login failed.' });
    }
  });

  router.post('/logout', async (req, res) => {
    try {
      const token = extractBearerToken(req);
      if (token) {
        await revokeToken(token);
      }
      return res.json({ ok: true });
    } catch (err) {
      console.error('[Auth] Logout error:', err);
      return res.status(500).json({ error: 'Logout failed.' });
    }
  });

  router.get('/me', requireAuth, async (req, res) => {
    const online = presenceService ? presenceService.isOnline(String(req.user._id)) : false;
    return res.json({
      user: publicUserProfile(req.user, online)
    });
  });

  return router;
}

module.exports = createAuthRouter;
