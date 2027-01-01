const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { isDbReady, waitForDbReady, usersCol, revokedTokensCol, toObjectId } = require('../db/mongo');

const FALLBACK_DEV_SECRET = crypto.randomBytes(32).toString('hex');

function getJwtSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16) {
    return process.env.JWT_SECRET;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET environment variable must be set in production');
  }
  return FALLBACK_DEV_SECRET;
}

function signAuthToken(user) {
  const jti = crypto.randomUUID();
  const tv = Number.isInteger(user.tokenVersion) ? user.tokenVersion : 0;
  const token = jwt.sign(
    {
      sub: String(user._id),
      username: user.username,
      playerId: user.playerId,
      jti,
      tv
    },
    getJwtSecret(),
    { expiresIn: '30d' }
  );
  return { token, jti, tv };
}

async function isTokenRevoked(jti) {
  if (!jti || !isDbReady()) return false;
  const found = await revokedTokensCol().findOne({ jti });
  return !!found;
}

async function revokeToken(token) {
  if (!token || !isDbReady()) return;
  try {
    const decoded = jwt.verify(token, getJwtSecret(), { ignoreExpiration: false });
    if (decoded && decoded.jti) {
      const expMs = decoded.exp ? decoded.exp * 1000 : Date.now() + 7 * 86400 * 1000;
      await revokedTokensCol().updateOne(
        { jti: decoded.jti },
        { $setOnInsert: { jti: decoded.jti, expiresAt: new Date(expMs) } },
        { upsert: true }
      );
    }
  } catch {
    // Token already invalid/expired; nothing to revoke
  }
}

async function verifyAuthToken(token, opts = {}) {
  if (!token || typeof token !== 'string') return null;
  try {
    const decoded = jwt.verify(token, getJwtSecret());
    if (!decoded || !decoded.sub) return null;
    if (!isDbReady()) await waitForDbReady(3500);
    if (!isDbReady()) return null;

    const oid = toObjectId(decoded.sub);
    if (!oid) return null;

    const projection = opts.includeAvatarImage === false
      ? { passwordHash: 0, hintAnswerHash: 0, email: 0, avatarImage: 0 }
      : { passwordHash: 0, hintAnswerHash: 0 };

    const [revoked, user] = await Promise.all([
      isTokenRevoked(decoded.jti),
      usersCol().findOne({ _id: oid }, { projection })
    ]);
    if (revoked || !user) return null;

    const currentTv = Number.isInteger(user.tokenVersion) ? user.tokenVersion : 0;
    const tokenTv = Number.isInteger(decoded.tv) ? decoded.tv : 0;
    if (currentTv !== tokenTv) return null;

    return { user, decoded };
  } catch {
    return null;
  }
}

function extractBearerToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return null;
}

function makeRequireAuth(opts = {}) {
  return async function authMiddleware(req, res, next) {
    if (!isDbReady()) {
      await waitForDbReady(3500);
    }
    if (!isDbReady()) {
      return res.status(503).json({ error: 'Database unavailable. Please try again shortly.' });
    }
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const verified = await verifyAuthToken(token, opts);
    if (!verified) {
      return res.status(401).json({ error: 'Invalid or expired session token.' });
    }
    req.user = verified.user;
    req.authToken = token;
    req.authDecoded = verified.decoded;
    next();
  };
}

const requireAuth = makeRequireAuth({ includeAvatarImage: true });
const requireAuthLight = makeRequireAuth({ includeAvatarImage: false });

async function optionalAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (token) {
    const verified = await verifyAuthToken(token);
    if (verified) {
      req.user = verified.user;
      req.authToken = token;
      req.authDecoded = verified.decoded;
    }
  }
  next();
}

module.exports = {
  signAuthToken,
  verifyAuthToken,
  revokeToken,
  extractBearerToken,
  requireAuth,
  requireAuthLight,
  optionalAuth
};
