/**
 * One-time admin creation / promotion script.
 * Usage:
 *   ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD="your-strong-12+-char-password" node scripts/setup-admin.js
 * Or (when promoting an existing account while preserving its current password & hint):
 *   ADMIN_EMAIL=admin@example.com node scripts/setup-admin.js --promote-existing
 *
 * Security rules:
 * - Never hardcode passwords in code.
 * - Rejects ADMIN_PASSWORD shorter than 12 characters.
 * - Ensures strictly one main admin (matches ADMIN_EMAIL) by demoting any other admin roles.
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { connectMongo, usersCol } = require('../db/mongo');

const MIN_ADMIN_PW_LEN = 12;

function normalizeEmail(raw) {
  return String(raw || '').replace(/\s+/g, '').toLowerCase();
}

async function run() {
  const email = normalizeEmail(process.env.ADMIN_EMAIL);
  const adminPassword = process.env.ADMIN_PASSWORD !== undefined ? String(process.env.ADMIN_PASSWORD) : '';
  const promoteExisting = process.argv.includes('--promote-existing');

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('[setup-admin] Error: ADMIN_EMAIL environment variable must be a valid email address.');
    process.exit(1);
  }

  if (adminPassword && adminPassword.length < MIN_ADMIN_PW_LEN) {
    console.error(`[setup-admin] Error: ADMIN_PASSWORD must be at least ${MIN_ADMIN_PW_LEN} characters.`);
    process.exit(1);
  }

  const db = await connectMongo();
  if (!db) {
    console.error('[setup-admin] Error: Could not connect to MongoDB.');
    process.exit(1);
  }

  const col = usersCol();
  const existing = await col.findOne({ email });

  if (!existing && !adminPassword) {
    console.error(`[setup-admin] Error: Account "${email}" does not exist yet. Provide ADMIN_PASSWORD (min ${MIN_ADMIN_PW_LEN} chars) to create it.`);
    process.exit(1);
  }

  if (existing && !adminPassword && !promoteExisting) {
    console.error(`[setup-admin] Error: Provide ADMIN_PASSWORD (min ${MIN_ADMIN_PW_LEN} chars) OR pass --promote-existing to promote "${email}" without altering its password.`);
    process.exit(1);
  }

  // Ensure only one main admin exists
  await col.updateMany(
    { role: 'admin', email: { $ne: email } },
    { $set: { role: 'user' }, $inc: { tokenVersion: 1 } }
  );

  if (existing) {
    const setFields = { role: 'admin', suspended: false };
    const incFields = {};
    if (adminPassword) {
      setFields.passwordHash = await bcrypt.hash(adminPassword, 10);
      setFields.passwordUpdatedAt = new Date();
      incFields.tokenVersion = 1;
    }
    const upd = { $set: setFields, $unset: { suspendedAt: '' } };
    if (Object.keys(incFields).length) upd.$inc = incFields;

    await col.updateOne({ _id: existing._id }, upd);
    console.log(`[setup-admin] Promoted existing account "${existing.username}" (${email}) to main admin.`);
  } else {
    const rawUsername = String(process.env.ADMIN_USERNAME || 'Admin').trim();
    const username = /^[a-zA-Z0-9_-]{3,20}$/.test(rawUsername) ? rawUsername : 'Admin';
    const passwordHash = await bcrypt.hash(adminPassword, 10);
    const now = new Date();
    let playerId = 'SUMO-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    while (await col.findOne({ playerId })) {
      playerId = 'SUMO-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    }

    await col.insertOne({
      username,
      usernameLower: username.toLowerCase(),
      email,
      passwordHash,
      hasHint: false,
      role: 'admin',
      suspended: false,
      tokenVersion: 0,
      playerId,
      avatar: 'sumo-red',
      createdAt: now,
      lastSeen: now,
      gamesPlayed: 0,
      gamesWon: 0,
      gamesLost: 0
    });
    console.log(`[setup-admin] Created new main admin account "${username}" (${email}).`);
  }

  process.exit(0);
}

run().catch((err) => {
  console.error('[setup-admin] Fatal error:', err && err.message ? err.message : err);
  process.exit(1);
});
