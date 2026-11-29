// Owner sign-in: one password (OWNER_PASSWORD) and a signed, HttpOnly session cookie.
// Nothing is stored on the server, so sessions survive Render restarts.
const crypto = require('crypto');

const COOKIE = 'kayal_owner';
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const MIN_PASSWORD = 10;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;

module.exports = function ownerAuth({ password, secret }) {
  // Fail closed: without a usable password and secret, nobody is the owner.
  const ready = Boolean(secret) && typeof password === 'string' && password.length >= MIN_PASSWORD;
  if (!ready) {
    console.error(`OWNER_PASSWORD (at least ${MIN_PASSWORD} characters) and LINK_SECRET are required; link creation is disabled.`);
  }

  const digest = (text) => crypto.createHash('sha256').update(String(text)).digest();
  const same = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));
  // The key includes the password, so changing the password signs everyone out.
  const mac = (expires) =>
    crypto.createHmac('sha256', `${secret}\n${password}`).update(`owner-session:${expires}`).digest('hex');

  function isOwner(req) {
    if (!ready) return false;
    const found = String(req.headers.cookie || '')
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(COOKIE + '='));
    if (!found) return false;
    const [expires, signature] = found.slice(COOKIE.length + 1).split('.');
    return Boolean(signature) && Number(expires) > Date.now() && same(signature, mac(expires));
  }

  function setCookie(req, res, value, maxAgeSeconds) {
    // Render terminates HTTPS in front of the app and reports it in this header.
    const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    res.setHeader('Set-Cookie',
      `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure}`);
  }

  // Failed sign-ins per visitor (Cloudflare, in front of Render, supplies the address).
  const fails = new Map();
  const visitor = (req) => req.headers['cf-connecting-ip'] || req.socket.remoteAddress || 'unknown';

  function login(req, res) {
    if (!ready) return res.status(503).json({ error: 'لم يتم ضبط كلمة مرور المالك على الخادم' });
    const now = Date.now();
    for (const [key, entry] of fails) if (entry.until <= now) fails.delete(key);
    const key = visitor(req);
    const entry = fails.get(key);
    if (entry && entry.count >= MAX_FAILS) {
      return res.status(429).json({ error: 'محاولات كثيرة، حاول بعد ربع ساعة' });
    }
    const attempt = req.body && req.body.password;
    if (typeof attempt !== 'string' || !same(attempt, password)) {
      fails.set(key, { count: (entry ? entry.count : 0) + 1, until: now + LOCK_MS });
      return res.status(401).json({ error: 'كلمة المرور غير صحيحة' });
    }
    fails.delete(key);
    const expires = now + SESSION_MS;
    setCookie(req, res, `${expires}.${mac(expires)}`, SESSION_MS / 1000);
    res.json({ ok: true });
  }

  function logout(req, res) {
    setCookie(req, res, '', 0);
    res.json({ ok: true });
  }

  function requireOwner(req, res, next) {
    if (isOwner(req)) return next();
    res.status(401).json({ error: 'يلزم تسجيل الدخول', login: true });
  }

  return { isOwner, login, logout, requireOwner };
};
