const dns = require('dns');
const { MongoClient, ObjectId } = require('mongodb');

if (typeof dns.setDefaultResultOrder === 'function') {
  try { dns.setDefaultResultOrder('ipv4first'); } catch {}
}

let client = null;
let db = null;
let dbReady = false;
let connectPromise = null;
let reconnectTimer = null;
let lastDbError = '';

async function ensureIndexes(database) {
  const users = database.collection('users');
  const friendships = database.collection('friendships');
  const revoked = database.collection('revoked_tokens');
  const challenges = database.collection('password_reset_challenges');
  const resets = database.collection('password_resets');
  const recoveryLocks = database.collection('recovery_locks');
  const pwaEvents = database.collection('pwa_events');
  const adminLogs = database.collection('admin_logs');

  await Promise.all([
    users.createIndex({ usernameLower: 1 }, { unique: true }),
    users.createIndex({ email: 1 }, { unique: true }),
    users.createIndex({ playerId: 1 }, { unique: true }),
    users.createIndex({ createdAt: -1 }),
    friendships.createIndex({ pairKey: 1 }, { unique: true }),
    friendships.createIndex({ fromUser: 1, status: 1, createdAt: -1 }),
    friendships.createIndex({ toUser: 1, status: 1, createdAt: -1 }),
    friendships.createIndex({ status: 1 }),
    revoked.createIndex({ jti: 1 }, { unique: true }),
    revoked.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    challenges.createIndex({ tokenHash: 1 }, { unique: true }),
    challenges.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    resets.createIndex({ tokenHash: 1 }, { unique: true }),
    resets.createIndex({ userId: 1, used: 1 }),
    resets.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    recoveryLocks.createIndex({ key: 1 }, { unique: true }),
    recoveryLocks.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    pwaEvents.createIndex({ clientKey: 1 }, { unique: true }),
    adminLogs.createIndex({ createdAt: -1 }),
    adminLogs.createIndex({ adminEmail: 1, createdAt: -1 }),
    users.createIndex({ suspended: 1 })
  ]);
}

async function tryConnectClient(uri) {
  const c = new MongoClient(uri, {
    connectTimeoutMS: 7000,
    serverSelectionTimeoutMS: 7000,
    waitQueueTimeoutMS: 10000,
    minPoolSize: 2,
    maxPoolSize: 50
  });
  await c.connect();
  c.on('close', () => {
    if (client === c) {
      dbReady = false;
      lastDbError = 'MongoDB connection closed.';
      scheduleReconnect();
    }
  });
  return c;
}

async function ensureSrvDns(uri) {
  if (!uri || !uri.startsWith('mongodb+srv://')) return;
  try {
    const hostPart = uri.slice('mongodb+srv://'.length).split('@').pop().split('/')[0].split('?')[0];
    if (!hostPart) return;
    await Promise.race([
      dns.promises.resolveSrv(`_mongodb._tcp.${hostPart}`),
      new Promise((_, reject) => setTimeout(() => reject(new Error('SRV timeout')), 1200))
    ]);
  } catch {
    dns.setServers(['8.8.8.8', '1.1.1.1']);
  }
}

function scheduleReconnect() {
  if (reconnectTimer || !process.env.MONGODB_URI) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (!isDbReady()) {
      connectMongo().catch(() => {});
    }
  }, 15000);
  if (reconnectTimer.unref) reconnectTimer.unref();
}

async function connectMongo() {
  const uri = process.env.MONGODB_URI;
  const dbName = process.env.MONGODB_DB || 'sumo_party';

  if (!uri) {
    lastDbError = 'MONGODB_URI environment variable is not set.';
    console.warn('[MongoDB] MONGODB_URI is not set. Social/account features are disabled; guest game rooms remain active.');
    return null;
  }

  if (connectPromise) return connectPromise;

  connectPromise = (async () => {
    try {
      await ensureSrvDns(uri);
      try {
        client = await tryConnectClient(uri);
      } catch (firstErr) {
        if (firstErr && /querySrv|EREFUSED|ECONNREFUSED|ETIMEOUT/i.test(firstErr.message)) {
          dns.setServers(['8.8.8.8', '1.1.1.1']);
          client = await tryConnectClient(uri);
        } else {
          throw firstErr;
        }
      }
      db = client.db(dbName);
      dbReady = true;
      lastDbError = '';
      console.log(`[MongoDB] Connected to database "${dbName}"`);
      ensureIndexes(db).catch((idxErr) => {
        console.warn('[MongoDB] Index ensure warning:', idxErr && idxErr.message ? idxErr.message : idxErr);
      });
      return db;
    } catch (err) {
      dbReady = false;
      if (err && /alert number 80|tlsv1 alert internal error/i.test(err.message)) {
        lastDbError = 'MongoDB Atlas rejected TLS handshake (check Atlas Network Access IP Allowlist includes 0.0.0.0/0).';
        console.error('[MongoDB] Hint: MongoDB Atlas rejected the TLS handshake (alert 80). Check Atlas -> Network Access -> IP Access List and add 0.0.0.0/0, and ensure Cluster0 is not paused.');
      } else if (err && /auth|bad auth|authentication failed/i.test(err.message)) {
        lastDbError = 'MongoDB authentication failed (check username/password in MONGODB_URI).';
      } else {
        lastDbError = 'MongoDB connection timed out or cluster unreachable.';
      }
      console.error('[MongoDB] Connection error:', err.message);
      scheduleReconnect();
      return null;
    } finally {
      connectPromise = null;
    }
  })();

  return connectPromise;
}

function getDbStatus() {
  return {
    configured: !!process.env.MONGODB_URI,
    ready: isDbReady(),
    error: isDbReady() ? null : (lastDbError || 'Not connected yet.')
  };
}

function getDb() {
  return db;
}

function isDbReady() {
  return dbReady && !!db;
}

async function waitForDbReady(maxWaitMs = 4000) {
  if (isDbReady()) return true;
  if (!process.env.MONGODB_URI) return false;
  const p = connectPromise || connectMongo();
  try {
    await Promise.race([
      p,
      new Promise((resolve) => setTimeout(resolve, maxWaitMs))
    ]);
  } catch {}
  return isDbReady();
}

function usersCol() {
  if (!db) throw new Error('Database not connected');
  return db.collection('users');
}

function friendshipsCol() {
  if (!db) throw new Error('Database not connected');
  return db.collection('friendships');
}

function revokedTokensCol() {
  if (!db) throw new Error('Database not connected');
  return db.collection('revoked_tokens');
}

function passwordResetChallengesCol() {
  if (!db) throw new Error('Database not connected');
  return db.collection('password_reset_challenges');
}

function passwordResetsCol() {
  if (!db) throw new Error('Database not connected');
  return db.collection('password_resets');
}

function recoveryLocksCol() {
  if (!db) throw new Error('Database not connected');
  return db.collection('recovery_locks');
}

function siteStatsCol() {
  if (!db) throw new Error('Database not connected');
  return db.collection('site_stats');
}

function pwaEventsCol() {
  if (!db) throw new Error('Database not connected');
  return db.collection('pwa_events');
}

function adminLogsCol() {
  if (!db) throw new Error('Database not connected');
  return db.collection('admin_logs');
}

function toObjectId(id) {
  if (id instanceof ObjectId) return id;
  if (typeof id === 'string' && ObjectId.isValid(id)) return new ObjectId(id);
  return null;
}

const WOODEN_FRAME_ID = 'wooden-ring';
const WOODEN_FRAME_WINS_REQUIRED = 11;

function getUnlockedFramesForUser(user) {
  const won = Math.max(0, Number((user && user.gamesWon) || 0));
  return won >= WOODEN_FRAME_WINS_REQUIRED ? [WOODEN_FRAME_ID] : [];
}

function getEquippedFrameForUser(user) {
  if (!user) return '';
  const won = Math.max(0, Number(user.gamesWon || 0));
  if (won >= WOODEN_FRAME_WINS_REQUIRED && user.equippedFrame === WOODEN_FRAME_ID) {
    return WOODEN_FRAME_ID;
  }
  return '';
}

async function claimFrameUnlockNotificationIfEligible(user) {
  if (!user || !user._id || !isDbReady()) return null;
  const won = Math.max(0, Number(user.gamesWon || 0));
  if (won < WOODEN_FRAME_WINS_REQUIRED || user.woodenFrameUnlockNotified === true) {
    return null;
  }
  try {
    const res = await usersCol().findOneAndUpdate(
      {
        _id: user._id,
        gamesWon: { $gte: WOODEN_FRAME_WINS_REQUIRED },
        woodenFrameUnlockNotified: { $ne: true }
      },
      { $set: { woodenFrameUnlockNotified: true, woodenFrameUnlockedAt: new Date() } },
      { returnDocument: 'after', projection: { passwordHash: 0, hintAnswerHash: 0, email: 0 } }
    );
    const updated = (res && res.value !== undefined) ? res.value : res;
    if (updated) {
      user.woodenFrameUnlockNotified = true;
      return WOODEN_FRAME_ID;
    }
  } catch {
    // ignore transient claim errors
  }
  return null;
}

function publicUserProfile(user, isOnline = false) {
  if (!user) return null;
  const played = user.gamesPlayed || 0;
  const won = user.gamesWon || 0;
  const lost = user.gamesLost || 0;
  const winPct = played > 0 ? Math.round((won / played) * 100) : 0;
  return {
    id: String(user._id),
    playerId: user.playerId,
    username: user.username,
    avatar: user.avatar || 'sumo-red',
    avatarImage: user.avatarImage || '',
    equippedFrame: getEquippedFrameForUser(user),
    online: !!isOnline,
    lastSeen: user.lastSeen || user.createdAt,
    gamesPlayed: played,
    gamesWon: won,
    gamesLost: lost,
    winPercentage: winPct
  };
}

function selfUserProfile(user, isOnline = false) {
  const pub = publicUserProfile(user, isOnline);
  if (!pub) return null;
  const hasHint = Boolean(user.hasHint || user.hintQuestion || user.hintAnswerHash);
  const won = pub.gamesWon || 0;
  const unlockedFrames = getUnlockedFramesForUser(user);
  return {
    ...pub,
    hasHint,
    unlockedFrames,
    frameProgress: {
      id: WOODEN_FRAME_ID,
      name: 'Wooden Dojo Ring',
      unlocked: won >= WOODEN_FRAME_WINS_REQUIRED,
      currentWins: won,
      requiredWins: WOODEN_FRAME_WINS_REQUIRED
    }
  };
}

module.exports = {
  connectMongo,
  getDb,
  isDbReady,
  waitForDbReady,
  getDbStatus,
  usersCol,
  friendshipsCol,
  revokedTokensCol,
  passwordResetChallengesCol,
  passwordResetsCol,
  recoveryLocksCol,
  siteStatsCol,
  pwaEventsCol,
  adminLogsCol,
  toObjectId,
  WOODEN_FRAME_ID,
  WOODEN_FRAME_WINS_REQUIRED,
  getUnlockedFramesForUser,
  getEquippedFrameForUser,
  claimFrameUnlockNotificationIfEligible,
  publicUserProfile,
  selfUserProfile
};
