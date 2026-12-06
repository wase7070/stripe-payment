// Security audit trail: one JSON line per event, each chained to the one before with an HMAC,
// so a line that is edited or removed from the middle shows. It is written to the server log;
// keeping it long-term needs an export or an append-only store.
const crypto = require('crypto');
const { redact } = require('./log');
const { clientIp } = require('./limits');

// Only these fields can ever be written.
const FIELDS = ['user', 'role', 'reason', 'permission', 'path', 'limit', 'invoice', 'amountFils', 'mfa', 'order'];

function createAudit({ secret, write = (line) => console.log(line), now = Date.now }) {
  const key = crypto.createHash('sha256').update(`audit\n${secret || crypto.randomBytes(32).toString('hex')}`).digest();
  const boot = crypto.randomBytes(6).toString('hex');
  let seq = 0;
  let previous = '';
  return function audit(event, details = {}) {
    const record = { audit: 1, at: new Date(now()).toISOString(), boot, seq: ++seq, event };
    // Visitors are recorded as a keyed hash: repeat sources are visible without storing addresses.
    if (details.req) record.source = crypto.createHmac('sha256', key).update(clientIp(details.req)).digest('hex').slice(0, 12);
    for (const name of FIELDS) {
      if (details[name] !== undefined) record[name] = typeof details[name] === 'string' ? redact(details[name]).slice(0, 80) : details[name];
    }
    record.prev = previous;
    previous = crypto.createHmac('sha256', key).update(JSON.stringify(record)).digest('hex');
    write(JSON.stringify({ ...record, mac: previous }));
  };
}

// Checks one server run's lines, in order.
function verifyAudit(lines, secret) {
  const key = crypto.createHash('sha256').update(`audit\n${secret}`).digest();
  let previous = '';
  let seq = 0;
  for (const line of lines) {
    const { mac, ...record } = JSON.parse(line);
    if (record.prev !== previous || record.seq !== ++seq) return false;
    if (crypto.createHmac('sha256', key).update(JSON.stringify(record)).digest('hex') !== mac) return false;
    previous = mac;
  }
  return true;
}

module.exports = { createAudit, verifyAudit };
