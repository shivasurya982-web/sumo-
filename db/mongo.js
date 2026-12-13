const dns = require('dns');
const { MongoClient, ObjectId } = require('mongodb');

let client = null;
let db = null;
let dbReady = false;

async function ensureIndexes(database) {
  const users = database.collection('users');
  const friendships = database.collection('friendships');
  const revoked = database.collection('revoked_tokens');

  await Promise.all([
    users.createIndex({ usernameLower: 1 }, { unique: true }),
    users.createIndex({ email: 1 }, { unique: true }),
    users.createIndex({ playerId: 1 }, { unique: true }),
    friendships.createIndex({ pairKey: 1 }, { unique: true }),
    friendships.createIndex({ fromUser: 1, status: 1 }),
    friendships.createIndex({ toUser: 1, status: 1 }),
    revoked.createIndex({ jti: 1 }, { unique: true }),
    revoked.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
  ]);
}

async function tryConnectClient(uri) {
  const c = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
    maxPoolSize: 20
  });
  await c.connect();
  return c;
}

async function ensureSrvDns(uri) {
  if (!uri || !uri.startsWith('mongodb+srv://')) return;
  try {
    const hostPart = uri.slice('mongodb+srv://'.length).split('@').pop().split('/')[0].split('?')[0];
    if (!hostPart) return;
    await Promise.race([
      dns.promises.resolveSrv(`_mongodb._tcp.${hostPart}`),
      new Promise((_, reject) => setTimeout(() => reject(new Error('SRV timeout')), 2000))
    ]);
  } catch {
    dns.setServers(['8.8.8.8', '1.1.1.1']);
  }
}

async function connectMongo() {
  const uri = process.env.MONGODB_URI;
  const dbName = process.env.MONGODB_DB || 'sumo_party';

  if (!uri) {
    console.warn('[MongoDB] MONGODB_URI is not set. Social/account features are disabled; guest game rooms remain active.');
    return null;
  }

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
    await ensureIndexes(db);
    dbReady = true;
    console.log(`[MongoDB] Connected to database "${dbName}"`);
    return db;
  } catch (err) {
    dbReady = false;
    console.error('[MongoDB] Connection error:', err.message);
    if (err && /alert number 80|tlsv1 alert internal error/i.test(err.message)) {
      console.error('[MongoDB] Hint: MongoDB Atlas rejected the TLS handshake (alert 80). Check Atlas -> Network Access -> IP Access List and add your current IP or 0.0.0.0/0, and ensure Cluster0 is not paused.');
    }
    return null;
  }
}

function getDb() {
  return db;
}

function isDbReady() {
  return dbReady && !!db;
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

function toObjectId(id) {
  if (id instanceof ObjectId) return id;
  if (typeof id === 'string' && ObjectId.isValid(id)) return new ObjectId(id);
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
    online: !!isOnline,
    lastSeen: user.lastSeen || user.createdAt,
    gamesPlayed: played,
    gamesWon: won,
    gamesLost: lost,
    winPercentage: winPct
  };
}

module.exports = {
  connectMongo,
  getDb,
  isDbReady,
  usersCol,
  friendshipsCol,
  revokedTokensCol,
  toObjectId,
  publicUserProfile
};
