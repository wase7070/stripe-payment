// Time-based one-time codes (RFC 6238), as used by authenticator apps: SHA-1, 6 digits, 30 seconds.
const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP = 30;

function base32Encode(buffer) {
  let bits = '';
  for (const byte of buffer) bits += byte.toString(2).padStart(8, '0');
  return (bits.match(/.{1,5}/g) || []).map((b) => ALPHABET[parseInt(b.padEnd(5, '0'), 2)]).join('');
}

function base32Decode(text) {
  const clean = String(text).toUpperCase().replace(/[\s=]/g, '');
  if (!clean || [...clean].some((c) => !ALPHABET.includes(c))) return null;
  const bits = [...clean].map((c) => ALPHABET.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from((bits.match(/.{8}/g) || []).map((b) => parseInt(b, 2)));
}

function codeAt(key, step, digits = 6) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = crypto.createHmac('sha1', key).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits).padStart(digits, '0');
}

// Returns the matching time step (one step of clock drift allowed), or null.
// A step at or before lastStep is refused, so a code cannot be used twice.
function verifyCode(secret, code, lastStep = -1, now = Date.now()) {
  const key = base32Decode(secret);
  if (!key || typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const current = Math.floor(now / 1000 / STEP);
  let match = null;
  for (const step of [current - 1, current, current + 1]) {
    if (crypto.timingSafeEqual(Buffer.from(codeAt(key, step)), Buffer.from(code)) && step > lastStep) match = step;
  }
  return match;
}

const newSecret = () => base32Encode(crypto.randomBytes(20));

module.exports = { base32Encode, base32Decode, codeAt, verifyCode, newSecret };
