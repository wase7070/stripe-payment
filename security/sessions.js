// Server-side sessions: the cookie holds only a random token. Signing out really revokes it.
// They live in memory, so a restart or the free plan's sleep signs everyone out.
const crypto = require('crypto');

const PER_USER = 5;
const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');
const https = (req) => req.headers['x-forwarded-proto'] === 'https';
// The __Host- prefix makes browsers insist on HTTPS, Path=/ and no Domain.
const cookieName = (req) => (https(req) ? '__Host-kayal_session' : 'kayal_session');

module.exports = function sessionStore({ idleMs = 30 * 60000, maxMs = 12 * 3600000, now = Date.now } = {}) {
  const sessions = new Map(); // keyed by the token's hash, never the token itself

  const expired = (s) => now() - s.lastSeen > idleMs || now() - s.created > maxMs;
  const sweep = () => { for (const [key, s] of sessions) if (expired(s)) sessions.delete(key); };

  function tokenFrom(req) {
    const prefix = cookieName(req) + '=';
    const part = String(req.headers.cookie || '').split(';').map((p) => p.trim()).find((p) => p.startsWith(prefix));
    return part ? part.slice(prefix.length) : null;
  }

  function setCookie(req, res, value, maxAge) {
    res.setHeader('Set-Cookie', `${cookieName(req)}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${https(req) ? '; Secure' : ''}`);
  }

  return {
    get(req) {
      const token = tokenFrom(req);
      if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
      const key = digest(token);
      const session = sessions.get(key);
      if (!session) return null;
      if (expired(session)) { sessions.delete(key); return null; }
      session.lastSeen = now();
      return session;
    },
    // A new token at every sign-in; whatever the browser presented before is revoked.
    start(req, res, user) {
      sweep();
      const old = tokenFrom(req);
      if (old) sessions.delete(digest(old));
      const mine = [...sessions].filter(([, s]) => s.name === user.name);
      for (const [key] of mine.slice(0, Math.max(0, mine.length - PER_USER + 1))) sessions.delete(key);
      const token = crypto.randomBytes(32).toString('base64url');
      sessions.set(digest(token), { name: user.name, role: user.role, created: now(), lastSeen: now() });
      setCookie(req, res, token, Math.floor(maxMs / 1000));
    },
    end(req, res) {
      const token = tokenFrom(req);
      if (token) sessions.delete(digest(token));
      setCookie(req, res, '', 0);
    },
    size: () => sessions.size,
  };
};
