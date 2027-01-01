const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { compareAsync, hashAsync } = require('../services/bcrypt-pool');
const {
  isDbReady,
  waitForDbReady,
  usersCol,
  passwordResetChallengesCol,
  passwordResetsCol,
  recoveryLocksCol,
  adminLogsCol,
  toObjectId,
  claimFrameUnlockNotificationIfEligible,
  selfUserProfile
} = require('../db/mongo');
const { signAuthToken, isConfiguredAdminUser, revokeToken, extractBearerToken, requireAuth } = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');

const PASSWORD_MIN_LEN = 8;
const BCRYPT_ROUNDS = 10;
const RECOVERY_MAX_ATTEMPTS = 5;
const RECOVERY_LOCK_MS = 15 * 60 * 1000;
const CHALLENGE_TTL_MS = 15 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 10 * 60 * 1000;

const DUMMY_BCRYPT_HASH = bcrypt.hashSync('sumo_party_dummy_constant_compare_key_!@#987', BCRYPT_ROUNDS);

function normalizeEmail(email) {
  return String(email || '').replace(/\s+/g, '').toLowerCase();
}

function normalizeIdentifier(identifier) {
  return String(identifier || '').replace(/\s+/g, '').toLowerCase();
}

function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validateUsername(username) {
  return /^[a-zA-Z0-9_-]{3,20}$/.test(username);
}

function normalizeSecretHint(hint) {
  return String(hint || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function validateSecretHint(hintRaw, passwordRaw = '', usernameLower = '') {
  const normalizedHint = normalizeSecretHint(hintRaw);
  if (normalizedHint.length < 2 || normalizedHint.length > 100) {
    return { error: 'Secret hint must be at least 2 characters.' };
  }
  if (usernameLower && normalizedHint === usernameLower) {
    return { error: 'Secret hint cannot be your username.' };
  }
  if (passwordRaw && normalizedHint === normalizeSecretHint(passwordRaw)) {
    return { error: 'Secret hint cannot be the same as your password.' };
  }
  return { normalizedHint };
}

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sha256Hex(val) {
  return crypto.createHash('sha256').update(String(val || '')).digest('hex');
}

function generatePlayerId() {
  return 'SUMO-' + crypto.randomBytes(3).toString('hex').toUpperCase();
}

async function findUserByIdentifier(identifierRaw, projection) {
  const col = usersCol();
  const normalized = normalizeIdentifier(identifierRaw);
  if (!normalized) return null;
  if (normalized.includes('@')) {
    return col.findOne({ email: normalized }, { projection });
  }
  let user = await col.findOne({ usernameLower: normalized }, { projection });
  if (!user) {
    // Fallback for any legacy account missing usernameLower
    user = await col.findOne(
      { username: new RegExp(`^${escapeRegex(normalized)}$`, 'i') },
      { projection }
    );
  }
  return user;
}

function createAuthRouter(presenceService) {
  const router = express.Router();

  const loginLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 120,
    message: 'Too many login requests from this network. Please try again in a few minutes.'
  });
  const loginAccountLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    keyFn: (req) => normalizeIdentifier(req.body && (req.body.identifier || req.body.email || req.body.username)),
    message: 'Too many failed or repeated login attempts for this account. Please try again in a few minutes.'
  });
  const registerLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: 'Too many registration attempts from this IP. Please try again later.'
  });
  const forgotStartLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    message: 'Too many recovery requests from this IP. Please try again later.'
  });
  const forgotVerifyLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: 'Too many recovery verification attempts from this IP. Please try again in 15 minutes.'
  });
  const forgotResetLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: 'Too many password reset requests from this IP. Please try again later.'
  });

  router.post('/register', registerLimiter, async (req, res) => {
    if (!isDbReady()) await waitForDbReady(3500);
    if (!isDbReady()) {
      return res.status(503).json({ error: 'Database unavailable. Try again shortly.' });
    }
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const username = String(body.username || '').trim();
      const email = normalizeEmail(body.email);
      const password = String(body.password || '');
      const confirmPassword = String(body.confirmPassword || '');
      const rawHint = body.hint !== undefined
        ? body.hint
        : (body.secretHint !== undefined ? body.secretHint : body.hintAnswer);

      if (!validateUsername(username)) {
        return res.status(400).json({ error: 'Username must be 3-20 characters (letters, numbers, _ or -).' });
      }
      if (!validateEmail(email)) {
        return res.status(400).json({ error: 'Enter a valid email address.' });
      }
      if (password.length < PASSWORD_MIN_LEN) {
        return res.status(400).json({ error: `Password must be at least ${PASSWORD_MIN_LEN} characters.` });
      }
      if (password !== confirmPassword) {
        return res.status(400).json({ error: 'Passwords do not match.' });
      }

      const usernameLower = username.toLowerCase();
      const hintCheck = validateSecretHint(rawHint, password, usernameLower);
      if (hintCheck.error) {
        return res.status(400).json({ error: hintCheck.error });
      }

      const col = usersCol();
      const existing = await col.findOne({
        $or: [{ usernameLower }, { email }]
      }, { projection: { _id: 1, usernameLower: 1 } });
      if (existing) {
        if (existing.usernameLower === usernameLower) {
          return res.status(409).json({ error: 'That username is already taken.' });
        }
        return res.status(409).json({ error: 'An account with that email already exists.' });
      }

      const [passwordHash, hintAnswerHash] = await Promise.all([
        hashAsync(password, BCRYPT_ROUNDS),
        hashAsync(hintCheck.normalizedHint, BCRYPT_ROUNDS)
      ]);
      const now = new Date();
      let doc = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        let playerId = generatePlayerId();
        while (await col.findOne({ playerId }, { projection: { _id: 1 } })) {
          playerId = generatePlayerId();
        }
        const candidate = {
          username,
          usernameLower,
          email,
          passwordHash,
          hintAnswerHash,
          hasHint: true,
          role: 'user',
          suspended: false,
          tokenVersion: 0,
          playerId,
          avatar: 'sumo-red',
          equippedFrame: '',
          woodenFrameUnlockNotified: false,
          createdAt: now,
          lastSeen: now,
          gamesPlayed: 0,
          gamesWon: 0,
          gamesLost: 0
        };
        try {
          const result = await col.insertOne(candidate);
          candidate._id = result.insertedId;
          doc = candidate;
          break;
        } catch (insErr) {
          if (insErr && insErr.code === 11000 && insErr.keyPattern && insErr.keyPattern.playerId && attempt < 4) {
            continue;
          }
          throw insErr;
        }
      }
      if (!doc) {
        return res.status(500).json({ error: 'Registration failed. Please try again.' });
      }

      const { token } = signAuthToken(doc);
      return res.status(201).json({
        token,
        user: selfUserProfile(doc, true)
      });
    } catch (err) {
      if (err && err.code === 11000) {
        return res.status(409).json({ error: 'Username or email already exists.' });
      }
      console.error('[Auth] Register error:', err && err.message ? err.message : 'Unknown error');
      return res.status(500).json({ error: 'Registration failed.' });
    }
  });

  router.post('/login', loginLimiter, loginAccountLimiter, async (req, res) => {
    if (!isDbReady()) await waitForDbReady(3500);
    if (!isDbReady()) {
      return res.status(503).json({ error: 'Database unavailable. Try again shortly.' });
    }
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const identifierRaw = String(body.identifier || body.email || body.username || '');
      const password = String(body.password || '');

      if (!normalizeIdentifier(identifierRaw) || !password) {
        return res.status(400).json({ error: 'Email/username and password are required.' });
      }

      const user = await findUserByIdentifier(identifierRaw, { hintAnswerHash: 0, adminConsoleHintHash: 0 });
      if (!user) {
        await compareAsync(password, DUMMY_BCRYPT_HASH);
        return res.status(401).json({ error: 'Invalid credentials.' });
      }

      const ok = await compareAsync(password, user.passwordHash);
      if (!ok) {
        return res.status(401).json({ error: 'Invalid credentials.' });
      }
      if (user.suspended === true) {
        return res.status(403).json({ error: 'Your account has been suspended.' });
      }

      await usersCol().updateOne({ _id: user._id }, { $set: { lastSeen: new Date() } }).catch(() => {});
      const { token } = signAuthToken(user);
      const online = presenceService ? presenceService.isOnline(String(user._id)) : true;

      let adminPayload = null;
      if (isConfiguredAdminUser(user)) {
        adminPayload = {
          isAdminAccount: true,
          hasAdminConsolePassword: Boolean(user.hasAdminConsolePassword || user.adminConsolePasswordHash),
          hasAdminConsoleHint: Boolean(user.hasAdminConsoleHint)
        };
      }

      const justUnlockedFrame = await claimFrameUnlockNotificationIfEligible(user);

      return res.json({
        token,
        user: selfUserProfile(user, online),
        ...(justUnlockedFrame ? { justUnlockedFrame } : {}),
        ...(adminPayload || {})
      });
    } catch (err) {
      console.error('[Auth] Login error:', err && err.message ? err.message : 'Unknown error');
      return res.status(500).json({ error: 'Login failed.' });
    }
  });

  router.post('/forgot/start', forgotStartLimiter, async (req, res) => {
    if (!isDbReady()) await waitForDbReady(3500);
    if (!isDbReady()) {
      return res.status(503).json({ error: 'Database unavailable. Try again shortly.' });
    }
    try {
      const identifierRaw = String(req.body.identifier || req.body.email || req.body.username || '');
      const identifierLower = normalizeIdentifier(identifierRaw);
      if (!identifierLower || identifierLower.length > 160) {
        return res.status(400).json({ error: 'Enter your email address or username.' });
      }

      const identifierHash = sha256Hex(identifierLower);
      const user = await findUserByIdentifier(identifierRaw, { _id: 1, hintAnswerHash: 1 });
      const hasRealHint = !!(user && user.hintAnswerHash);

      const challengeToken = crypto.randomBytes(24).toString('hex');
      const now = new Date();
      await passwordResetChallengesCol().insertOne({
        tokenHash: sha256Hex(challengeToken),
        identifierHash,
        userId: hasRealHint ? String(user._id) : null,
        used: false,
        createdAt: now,
        expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS)
      });

      return res.json({
        ok: true,
        challengeToken
      });
    } catch (err) {
      console.error('[Auth] Forgot start error:', err && err.message ? err.message : 'Unknown error');
      return res.status(500).json({ error: 'Could not start password recovery.' });
    }
  });

  router.post('/forgot/verify', forgotVerifyLimiter, async (req, res) => {
    if (!isDbReady()) await waitForDbReady(3500);
    if (!isDbReady()) {
      return res.status(503).json({ error: 'Database unavailable. Try again shortly.' });
    }
    try {
      const identifierRaw = String(req.body.identifier || '');
      const challengeToken = String(req.body.challengeToken || '').trim();
      const rawHint = req.body.hint !== undefined
        ? req.body.hint
        : (req.body.secretHint !== undefined ? req.body.secretHint : req.body.answer);

      if (!normalizeIdentifier(identifierRaw) || !challengeToken || !String(rawHint || '').trim()) {
        return res.status(400).json({ error: 'Enter your secret hint.' });
      }

      const identifierLower = normalizeIdentifier(identifierRaw);
      const identifierHash = sha256Hex(identifierLower);
      const idLockKey = `id:${identifierHash}`;
      const locksCol = recoveryLocksCol();
      const now = new Date();

      const existingLock = await locksCol.findOne({ key: idLockKey });
      if (existingLock && existingLock.lockedUntil && new Date(existingLock.lockedUntil) > now) {
        const retryAfterSec = Math.max(1, Math.ceil((new Date(existingLock.lockedUntil).getTime() - now.getTime()) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        return res.status(429).json({
          error: 'Too many wrong answers. Password recovery is locked for 15 minutes.',
          retryAfterSec
        });
      }

      const challenge = await passwordResetChallengesCol().findOne({
        tokenHash: sha256Hex(challengeToken),
        identifierHash,
        used: false,
        expiresAt: { $gt: now }
      });
      if (!challenge) {
        return res.status(400).json({ error: 'Recovery session expired. Please start again.' });
      }

      const normalizedHint = normalizeSecretHint(rawHint);
      let user = null;
      if (challenge.userId) {
        const oid = toObjectId(challenge.userId);
        if (oid) {
          user = await usersCol().findOne({ _id: oid }, { projection: { _id: 1, hintAnswerHash: 1 } });
        }
      }

      const targetHash = (user && user.hintAnswerHash) ? user.hintAnswerHash : DUMMY_BCRYPT_HASH;
      const hashMatched = await compareAsync(normalizedHint, targetHash);
      const matched = !!(user && user.hintAnswerHash && hashMatched);

      if (!matched) {
        const priorExpired = existingLock && existingLock.lockedUntil && new Date(existingLock.lockedUntil) <= now;
        const nextAttempts = (priorExpired ? 0 : (existingLock && existingLock.attempts ? existingLock.attempts : 0)) + 1;

        if (nextAttempts >= RECOVERY_MAX_ATTEMPTS) {
          const lockedUntil = new Date(Date.now() + RECOVERY_LOCK_MS);
          await locksCol.updateOne(
            { key: idLockKey },
            {
              $set: {
                key: idLockKey,
                attempts: nextAttempts,
                lockedUntil,
                updatedAt: now,
                expiresAt: new Date(lockedUntil.getTime() + 60000)
              }
            },
            { upsert: true }
          );
          res.setHeader('Retry-After', String(Math.ceil(RECOVERY_LOCK_MS / 1000)));
          return res.status(429).json({
            error: 'Too many wrong answers. Password recovery is locked for 15 minutes.',
            retryAfterSec: Math.ceil(RECOVERY_LOCK_MS / 1000)
          });
        }

        await locksCol.updateOne(
          { key: idLockKey },
          {
            $set: {
              key: idLockKey,
              attempts: nextAttempts,
              lockedUntil: null,
              updatedAt: now,
              expiresAt: new Date(Date.now() + 30 * 60 * 1000)
            }
          },
          { upsert: true }
        );
        const attemptsRemaining = RECOVERY_MAX_ATTEMPTS - nextAttempts;
        return res.status(401).json({
          error: "That didn't match. If you never set a hint, you can't reset this way.",
          attemptsRemaining
        });
      }

      const consumed = await passwordResetChallengesCol().findOneAndUpdate(
        { _id: challenge._id, used: false },
        { $set: { used: true, usedAt: now } }
      );
      const consumedDoc = (consumed && consumed.value !== undefined) ? consumed.value : consumed;
      if (!consumedDoc) {
        return res.status(400).json({ error: 'Recovery session already used. Please start again.' });
      }

      await locksCol.deleteOne({ key: idLockKey });

      const resetToken = crypto.randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);
      await passwordResetsCol().insertOne({
        tokenHash: sha256Hex(resetToken),
        userId: String(user._id),
        used: false,
        createdAt: now,
        expiresAt
      });

      return res.json({
        ok: true,
        resetToken,
        expiresInSec: Math.floor(RESET_TOKEN_TTL_MS / 1000)
      });
    } catch (err) {
      console.error('[Auth] Forgot verify error:', err && err.message ? err.message : 'Unknown error');
      return res.status(500).json({ error: 'Could not verify recovery hint.' });
    }
  });

  router.post('/forgot/reset', forgotResetLimiter, async (req, res) => {
    if (!isDbReady()) await waitForDbReady(3500);
    if (!isDbReady()) {
      return res.status(503).json({ error: 'Database unavailable. Try again shortly.' });
    }
    try {
      const resetToken = String(req.body.resetToken || '').trim();
      const newPassword = String(req.body.newPassword || '');
      const confirmPassword = String(req.body.confirmPassword || '');

      if (!resetToken) {
        return res.status(400).json({ error: 'Reset token is required.' });
      }
      if (newPassword.length < PASSWORD_MIN_LEN) {
        return res.status(400).json({ error: `New password must be at least ${PASSWORD_MIN_LEN} characters.` });
      }
      if (newPassword !== confirmPassword) {
        return res.status(400).json({ error: 'Passwords do not match.' });
      }

      const now = new Date();
      const claimResult = await passwordResetsCol().findOneAndUpdate(
        {
          tokenHash: sha256Hex(resetToken),
          used: false,
          expiresAt: { $gt: now }
        },
        { $set: { used: true, usedAt: now } }
      );
      const resetDoc = (claimResult && claimResult.value !== undefined) ? claimResult.value : claimResult;
      if (!resetDoc || !resetDoc.userId) {
        return res.status(400).json({ error: 'Invalid or expired reset token. Please restart password recovery.' });
      }

      const oid = toObjectId(resetDoc.userId);
      if (!oid) {
        return res.status(400).json({ error: 'Invalid reset token.' });
      }
      const targetCheck = await usersCol().findOne({ _id: oid }, { projection: { _id: 1, suspended: 1 } });
      if (!targetCheck) {
        return res.status(404).json({ error: 'Account no longer exists.' });
      }
      if (targetCheck.suspended === true) {
        return res.status(403).json({ error: 'This account has been suspended.' });
      }

      const passwordHash = await hashAsync(newPassword, BCRYPT_ROUNDS);
      const upd = await usersCol().updateOne(
        { _id: oid },
        { $set: { passwordHash, passwordUpdatedAt: now }, $inc: { tokenVersion: 1 } }
      );
      if (!upd || upd.matchedCount === 0) {
        return res.status(404).json({ error: 'Account no longer exists.' });
      }

      await passwordResetsCol().updateMany(
        { userId: String(oid), used: false },
        { $set: { used: true, usedAt: now } }
      );

      if (presenceService && typeof presenceService.revokeSessionsForUser === 'function') {
        await presenceService.revokeSessionsForUser(
          String(oid),
          null,
          'Your password was reset. Please sign in with your new password.'
        );
      }

      return res.json({
        ok: true,
        message: 'Password reset successful! All previous sessions were signed out.'
      });
    } catch (err) {
      console.error('[Auth] Forgot reset error:', err && err.message ? err.message : 'Unknown error');
      return res.status(500).json({ error: 'Could not reset password.' });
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
      console.error('[Auth] Logout error:', err && err.message ? err.message : 'Unknown error');
      return res.status(500).json({ error: 'Logout failed.' });
    }
  });

  router.get('/me', requireAuth, async (req, res) => {
    try {
      const online = presenceService ? presenceService.isOnline(String(req.user._id)) : false;
      const justUnlockedFrame = await claimFrameUnlockNotificationIfEligible(req.user);
      return res.json({
        user: selfUserProfile(req.user, online),
        ...(justUnlockedFrame ? { justUnlockedFrame } : {})
      });
    } catch (err) {
      console.error('[Auth] /me error:', err && err.message ? err.message : 'Unknown error');
      return res.status(500).json({ error: 'Could not load profile.' });
    }
  });

  return router;
}

module.exports = createAuthRouter;
module.exports.validateSecretHint = validateSecretHint;
module.exports.normalizeSecretHint = normalizeSecretHint;
