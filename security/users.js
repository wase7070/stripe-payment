// Accounts come from the server's environment: the app has no database and no self-service reset.
const { ROLES } = require('./roles');
const password = require('./password');
const totp = require('./totp');

const LEGACY_MIN = 10;

// AUTH_USERS: base64 (or plain) JSON list of { name, role, password: <argon2id>, totp: <base32> }.
function parseUsers(text) {
  const raw = String(text).trim();
  const list = JSON.parse(raw.startsWith('[') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
  if (!Array.isArray(list) || !list.length) throw new Error('the list is empty');
  const users = new Map();
  for (const entry of list) {
    const name = String(entry.name || '').toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(name)) throw new Error('a user name is invalid');
    if (users.has(name)) throw new Error('a user name is repeated');
    if (!Object.hasOwn(ROLES, entry.role)) throw new Error('a role is unknown');
    if (!password.parse(entry.password)) throw new Error('a password hash is not an acceptable argon2id hash');
    const key = totp.base32Decode(entry.totp || '');
    if (!key || key.length < 20) throw new Error('every user needs a 160-bit authenticator secret');
    users.set(name, { name, role: entry.role, password: entry.password, totp: entry.totp });
  }
  if (![...users.values()].some((u) => u.role === 'admin')) throw new Error('there is no administrator');
  return users;
}

// mode "users": named accounts with MFA. mode "owner": the single OWNER_PASSWORD, kept so an
// upgrade does not lock the owner out. A broken AUTH_USERS disables sign-in; it never falls back.
function loadAccounts(env, log = console.error) {
  if (env.AUTH_USERS) {
    try {
      if (!password.available) throw new Error('this Node version has no argon2id (24.7 or newer is needed)');
      return { mode: 'users', users: parseUsers(env.AUTH_USERS) };
    } catch (err) {
      // JSON errors can quote the input, so only our own messages are shown.
      log(`AUTH_USERS is not usable, sign-in is disabled: ${err instanceof SyntaxError ? 'it is not valid JSON' : err.message}`);
      return { mode: 'disabled' };
    }
  }
  if (typeof env.OWNER_PASSWORD === 'string' && env.OWNER_PASSWORD.length >= LEGACY_MIN) {
    log('SECURITY NOTICE: single owner password without a second factor. Set AUTH_USERS to require MFA.');
    return { mode: 'owner', ownerPassword: env.OWNER_PASSWORD };
  }
  log('No usable AUTH_USERS or OWNER_PASSWORD; sign-in and link creation are disabled.');
  return { mode: 'disabled' };
}

module.exports = { parseUsers, loadAccounts };
