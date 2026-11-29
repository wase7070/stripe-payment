// Argon2id password hashing with Node's built-in implementation (Node 24.7 or newer).
const crypto = require('crypto');

const PARAMS = { memory: 19456, passes: 2, parallelism: 1 }; // OWASP minimum: 19 MiB, t=2, p=1
const TAG = 32;
const MIN_LENGTH = 12;
const MAX_LENGTH = 128;
const available = typeof crypto.argon2 === 'function';

// Each hash needs 19 MiB, so only a few run at once; a flood cannot exhaust the server's memory.
const MAX_RUNNING = 2;
const MAX_WAITING = 20;
let running = 0;
const waiting = [];
class Busy extends Error {}

async function slot(work) {
  if (running >= MAX_RUNNING) {
    if (waiting.length >= MAX_WAITING) throw new Busy('too many password checks');
    await new Promise((resolve) => waiting.push(resolve));
  } else running++;
  try { return await work(); } finally {
    const next = waiting.shift();
    if (next) next(); else running--;
  }
}

const derive = (password, salt, { memory, passes, parallelism }, length) => slot(() => new Promise((resolve, reject) => {
  crypto.argon2('argon2id', { message: Buffer.from(password.normalize('NFC')), nonce: salt, memory, passes, parallelism, tagLength: length },
    (err, key) => (err ? reject(err) : resolve(key)));
}));

const b64 = (buffer) => buffer.toString('base64').replace(/=+$/, '');
const encode = (salt, key, p = PARAMS) => `$argon2id$v=19$m=${p.memory},t=${p.passes},p=${p.parallelism}$${b64(salt)}$${b64(key)}`;

// Strict reading of the stored text; unreasonable costs are refused.
function parse(text) {
  const m = /^\$argon2id\$v=19\$m=(\d{1,7}),t=(\d{1,2}),p=(\d)\$([A-Za-z0-9+/]{16,86})\$([A-Za-z0-9+/]{22,86})$/.exec(String(text));
  if (!m) return null;
  const params = { memory: Number(m[1]), passes: Number(m[2]), parallelism: Number(m[3]) };
  if (params.memory < PARAMS.memory || params.memory > 262144 || params.passes < PARAMS.passes || params.passes > 10 || params.parallelism < 1 || params.parallelism > 4) return null;
  return { params, salt: Buffer.from(m[4], 'base64'), key: Buffer.from(m[5], 'base64') };
}

async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < MIN_LENGTH || password.length > MAX_LENGTH) {
    throw new Error(`The password must be ${MIN_LENGTH} to ${MAX_LENGTH} characters.`);
  }
  const salt = crypto.randomBytes(16);
  return encode(salt, await derive(password, salt, PARAMS, TAG));
}

async function verifyPassword(password, stored) {
  const found = parse(stored);
  if (!found || typeof password !== 'string' || password.length > MAX_LENGTH) return false;
  const key = await derive(password, found.salt, found.params, found.key.length);
  return crypto.timingSafeEqual(key, found.key);
}

module.exports = { available, hashPassword, verifyPassword, parse, Busy, PARAMS, MIN_LENGTH };
