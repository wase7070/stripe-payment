// Nothing secret reaches the logs: error objects are never dumped, and known shapes are masked.
const PATTERNS = [
  [/(pi|seti)_[A-Za-z0-9]+_secret_[A-Za-z0-9]+/g, '[client-secret]'],
  [/\b(sk|rk|pk)_(live|test)_[A-Za-z0-9*]+/g, '[stripe-key]'],
  [/\bwhsec_[A-Za-z0-9]+/g, '[webhook-secret]'],
  [/\$argon2id\$[^\s"']+/g, '[password-hash]'],
  [/postgres(ql)?:\/\/[^\s"']+/g, '[database-url]'],
  [/\b(sig|password|code|totp|token|secret|authorization|cookie)(["']?\s*[=:]\s*["']?)[^\s"'&,;}]+/gi, '$1$2[hidden]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]'],
  [/\b(?:\d[ -]?){13,19}\b/g, '[number]'],
  [/\b[0-9a-f]{40,}\b/gi, '[hex]'],
];

function redact(text) {
  let out = String(text);
  for (const [pattern, replacement] of PATTERNS) out = out.replace(pattern, replacement);
  return out.replace(/[\r\n]+/g, ' ').slice(0, 400); // one line: log entries cannot be forged
}

function logError(label, err) {
  const parts = [err && err.type, err && err.code, err && err.statusCode, err && err.message].filter(Boolean);
  console.error(`${label}: ${redact(parts.join(' | ') || 'unknown error')}`);
}

module.exports = { redact, logError };
