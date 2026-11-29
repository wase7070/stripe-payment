// Sign-in, sessions and permission checks. Every protected route asks the server, never the page.
const crypto = require('crypto');
const { verifyPassword, hashPassword, available, Busy } = require('./security/password');
const totp = require('./security/totp');
const { ROLES, can } = require('./security/roles');
const { loadAccounts } = require('./security/users');
const sessionStore = require('./security/sessions');
const { counter, clientIp } = require('./security/limits');
const { logError } = require('./security/log');

const LOCK_MS = 15 * 60000;
const minutes = (value, fallback) => (Number(value) > 0 ? Number(value) : fallback);
const digest = (text) => crypto.createHash('sha256').update(String(text)).digest();
const same = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));

module.exports = function createAuth({ env, audit, now = Date.now }) {
  const accounts = loadAccounts(env);
  const sessions = sessionStore({
    idleMs: minutes(env.SESSION_IDLE_MINUTES, 30) * 60000,
    maxMs: minutes(env.SESSION_MAX_HOURS, 12) * 3600000,
    now,
  });
  // 5 wrong tries lock that visitor out of that account; 20 from anywhere lock the account itself.
  const perVisitor = counter({ limit: 5, windowMs: LOCK_MS, now });
  const perAccount = counter({ limit: 20, windowMs: LOCK_MS, now });
  const usedSteps = new Map(); // last accepted one-time code per user
  // An unknown name costs the same work as a wrong password, so names cannot be discovered.
  const decoy = accounts.mode === 'users' && available ? hashPassword(crypto.randomBytes(24).toString('base64')) : null;

  async function check(body) {
    const given = typeof body.password === 'string' ? body.password : '';
    if (accounts.mode === 'owner') return same(given, accounts.ownerPassword) ? { name: 'owner', role: 'admin' } : null;
    const user = accounts.users.get(String(body.username || '').toLowerCase());
    const passwordOk = await verifyPassword(given, user ? user.password : await decoy);
    if (!user || !passwordOk) return null;
    const step = totp.verifyCode(user.totp, body.code, usedSteps.get(user.name), now());
    if (step === null) return null;
    usedSteps.set(user.name, step);
    return user;
  }

  async function login(req, res) {
    if (accounts.mode === 'disabled') return res.status(503).json({ error: 'لم يتم ضبط كلمة مرور المالك على الخادم' });
    const body = req.body || {};
    const name = accounts.mode === 'users' ? String(body.username || '').toLowerCase().slice(0, 32) : 'owner';
    const visitorKey = `${name}|${clientIp(req)}`;
    if (perVisitor.blocked(visitorKey) || perAccount.blocked(name)) {
      audit('auth.locked', { req, user: name });
      return res.status(429).json({ error: 'محاولات كثيرة، حاول بعد ربع ساعة' });
    }
    // The try is counted before the slow check, so simultaneous guesses cannot slip past the lock.
    perVisitor.add(visitorKey);
    perAccount.add(name);
    let user;
    try {
      user = await check(body);
    } catch (err) {
      if (err instanceof Busy) return res.status(429).json({ error: 'طلبات كثيرة، حاول بعد قليل' });
      logError('sign-in check failed', err);
      return res.status(500).json({ error: 'تعذر تسجيل الدخول' });
    }
    if (!user) {
      audit('auth.failed', { req, user: name });
      // One message for every cause: name, password or code.
      return res.status(401).json({ error: accounts.mode === 'users' ? 'بيانات الدخول غير صحيحة' : 'كلمة المرور غير صحيحة' });
    }
    perVisitor.clear(visitorKey);
    perAccount.clear(name);
    sessions.start(req, res, user);
    audit('auth.signed_in', { req, user: user.name, role: user.role, mfa: accounts.mode === 'users' });
    res.json({ ok: true });
  }

  function logout(req, res) {
    const session = sessions.get(req);
    if (session) audit('auth.signed_out', { req, user: session.name });
    sessions.end(req, res);
    res.json({ ok: true });
  }

  function status(req, res) {
    const session = sessions.get(req);
    res.json({
      owner: Boolean(session), // "signed in"; the name is kept for the current pages
      accounts: accounts.mode === 'users',
      ...(session ? { user: session.name, role: session.role, permissions: ROLES[session.role] } : {}),
    });
  }

  const requirePermission = (permission) => (req, res, next) => {
    const session = sessions.get(req);
    if (!session) return res.status(401).json({ error: 'يلزم تسجيل الدخول', login: true });
    if (!can(session.role, permission)) {
      audit('authz.denied', { req, user: session.name, role: session.role, permission, path: req.path });
      return res.status(403).json({ error: 'ليس لديك صلاحية لهذا الإجراء' });
    }
    req.user = { name: session.name, role: session.role };
    next();
  };

  return { mode: accounts.mode, login, logout, status, requirePermission };
};
