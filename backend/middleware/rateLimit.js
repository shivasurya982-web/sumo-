/**
 * Lightweight in-memory fixed/sliding window rate limiter keyed by client IP
 * (and optional custom key suffix) with bounded memory cleanup.
 */
function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 20,
  message = 'Too many requests. Please try again later.',
  keyFn = null
} = {}) {
  const hits = new Map();

  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [k, entry] of hits) {
      if (!entry || now >= entry.resetAt) {
        hits.delete(k);
      }
    }
  }, Math.min(windowMs, 5 * 60 * 1000));
  if (cleanupInterval.unref) cleanupInterval.unref();

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const rawIp = String(req.ip || (req.socket && req.socket.remoteAddress) || 'unknown');
    const custom = keyFn ? String(keyFn(req) || '') : '';
    const key = custom ? `${rawIp}:${custom}` : rawIp;

    let entry = hits.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
    }
    entry.count += 1;
    hits.set(key, entry);

    const remaining = Math.max(0, max - entry.count);
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (entry.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: message,
        retryAfterSec
      });
    }
    return next();
  };
}

module.exports = { createRateLimiter };
