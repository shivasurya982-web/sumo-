const express = require('express');
const { isDbReady, usersCol, publicUserProfile } = require('../db/mongo');

function createLeaderboardRouter(presenceService) {
  const router = express.Router();

  router.get('/', async (req, res) => {
    if (!isDbReady()) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }
    try {
      const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 25);
      const docs = await usersCol()
        .find(
          {
            suspended: { $ne: true },
            $or: [{ gamesWon: { $gt: 0 } }, { gamesPlayed: { $gt: 0 } }]
          },
          { projection: { passwordHash: 0, hintAnswerHash: 0, email: 0, adminConsolePasswordHash: 0, adminConsoleHintHash: 0 } }
        )
        .sort({ gamesWon: -1, gamesLost: 1, gamesPlayed: -1, createdAt: 1 })
        .limit(limit)
        .toArray();

      const leaders = docs.map((u, idx) => ({
        rank: idx + 1,
        ...publicUserProfile(u, presenceService ? presenceService.isOnline(String(u._id)) : false)
      }));

      return res.json({ leaderboard: leaders });
    } catch (err) {
      console.error('[Leaderboard] Query error:', err && err.message ? err.message : 'Unknown error');
      return res.status(500).json({ error: 'Could not load leaderboard.' });
    }
  });

  return router;
}

module.exports = createLeaderboardRouter;
