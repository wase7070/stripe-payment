// In-memory rate limits and lockout counters (one server instance).
const MAX_KEYS = 20000;

// Cloudflare, in front of Render, sets this header itself and replaces any value sent by a visitor.
const clientIp = (req) => String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || 'unknown');

function counter({ limit, windowMs, now = Date.now }) {
  const entries = new Map();
  const read = (key) => {
    const entry = entries.get(key);
    if (entry && entry.until <= now()) { entries.delete(key); return null; }
    return entry || null;
  };
  return {
    blocked: (key) => { const e = read(key); return Boolean(e && e.count >= limit); },
    add(key) {
      let entry = read(key);
      if (!entry) {
        if (entries.size >= MAX_KEYS) entries.delete(entries.keys().next().value); // bounded memory
        entry = { count: 0, until: now() + windowMs };
        entries.set(key, entry);
      }
      entry.count++;
      if (entry.count === limit) entry.until = now() + windowMs; // a full lock period from the last try
      return entry.count;
    },
    clear: (key) => entries.delete(key),
    retryAfter: (key) => { const e = read(key); return e ? Math.ceil((e.until - now()) / 1000) : 0; },
  };
}

function rateLimit({ name, limit, windowMs = 60000, key = clientIp, audit }) {
  const hits = counter({ limit, windowMs });
  return (req, res, next) => {
    const id = key(req);
    if (hits.blocked(id)) {
      res.setHeader('Retry-After', String(hits.retryAfter(id)));
      return res.status(429).json({ error: 'طلبات كثيرة، حاول بعد قليل' });
    }
    if (hits.add(id) === limit && audit) audit('ratelimit.reached', { req, limit: name });
    next();
  };
}

module.exports = { clientIp, counter, rateLimit };
