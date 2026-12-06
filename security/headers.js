// HTTPS, security headers, Content Security Policy and cross-site request protection.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Inline scripts are allowed only by the hash of their exact text, read from the served files.
function inlineScriptHashes(files) {
  const hashes = new Set();
  for (const file of files) {
    let html;
    // Browsers turn CRLF into LF before hashing a script, so the same is done here.
    try { html = fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n'); } catch { continue; }
    for (const m of html.matchAll(/<script(?![^>]*\ssrc=)([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (m[2]) hashes.add(`'sha256-${crypto.createHash('sha256').update(m[2]).digest('base64')}'`);
    }
  }
  return [...hashes];
}

const FONTS_CSS = 'https://fonts.googleapis.com';
const FONTS = 'https://fonts.gstatic.com';
const STRIPE_JS = ['https://js.stripe.com', 'https://*.js.stripe.com'];

function policy({ scripts, stripe }) {
  const directives = {
    'default-src': ["'self'"],
    'base-uri': ["'none'"],
    'object-src': ["'none'"],
    'frame-ancestors': ["'none'"],
    'form-action': ["'self'"],
    'script-src': ["'self'", ...scripts, ...(stripe ? [...STRIPE_JS, 'https://maps.googleapis.com'] : [])],
    // Inline style attributes are used by the pages and by Stripe's elements.
    'style-src': ["'self'", "'unsafe-inline'", FONTS_CSS],
    'font-src': ["'self'", FONTS, 'data:'],
    'img-src': ["'self'", 'data:', ...(stripe ? ['https://*.stripe.com'] : [])],
    // The pay page's script fetches the font stylesheet itself to style Stripe's card field.
    'connect-src': ["'self'", ...(stripe ? ['https://api.stripe.com', 'https://maps.googleapis.com', FONTS_CSS] : [])],
    'frame-src': stripe ? [...STRIPE_JS, 'https://hooks.stripe.com'] : ["'none'"],
  };
  return Object.entries(directives).map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');
}

const API = /^\/(api|login|logout|session|generate-link|invoice-status|create-payment-intent|wallet-status|shop\/(catalog|checkout))(\/|$)/i;
// The address is decoded first, exactly as the file server will read it.
function isPayPath(requestPath) {
  let decoded;
  try { decoded = decodeURIComponent(requestPath); } catch { return true; } // unreadable: never the new build
  return /^\/+pay([./]|$)/i.test(path.posix.normalize(decoded.replace(/\\/g, '/')));
}

function securityHeaders({ publicDir = 'public', uiDir, enforcePayCsp = false }) {
  const owner = inlineScriptHashes([path.join(uiDir || publicDir, 'index.html')]);
  const pay = inlineScriptHashes([path.join(publicDir, 'pay.html')]);
  const ownerCsp = policy({ scripts: owner, stripe: false });
  const payCsp = policy({ scripts: pay, stripe: true });

  return (req, res, next) => {
    const proto = req.headers['x-forwarded-proto'];
    if (proto === 'http') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(403).json({ error: 'HTTPS مطلوب' });
      return res.redirect(308, `https://${req.headers.host}${req.originalUrl}`);
    }
    if (proto === 'https') res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    // "payment" is deliberately not restricted: Apple Pay and Google Pay need it.
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

    if (API.test(req.path)) {
      res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    } else if (isPayPath(req.path)) {
      // The customer's page only reports violations until it has been tried with real wallets.
      res.setHeader(enforcePayCsp ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only', payCsp);
      if (!enforcePayCsp) res.setHeader('Content-Security-Policy', "frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
    } else {
      res.setHeader('Content-Security-Policy', ownerCsp);
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    }
    next();
  };
}

// No cross-origin access is offered (no CORS headers at all), and a request that changes
// something must come from this site. The session cookie is also SameSite=Strict.
function sameOriginOnly({ audit }) {
  return (req, res, next) => {
    const changes = !['GET', 'HEAD'].includes(req.method);
    if (!changes && !API.test(req.path)) return next();
    const site = req.headers['sec-fetch-site'];
    const origin = req.headers.origin;
    let foreign = Boolean(site) && !['same-origin', 'none'].includes(site);
    if (origin) {
      try { foreign = foreign || new URL(origin).host !== req.headers.host; } catch { foreign = true; }
    }
    // A link opened from WhatsApp is a cross-site navigation to a page, never to these routes with changes.
    if (foreign) {
      if (audit) audit('csrf.rejected', { req, path: req.path });
      return res.status(403).json({ error: 'طلب من موقع آخر مرفوض' });
    }
    next();
  };
}

// The app takes small JSON bodies only. There are no file uploads, so every upload is refused.
function jsonOnly(req, res, next) {
  const hasBody = Number(req.headers['content-length']) > 0 || req.headers['transfer-encoding'] !== undefined;
  if (hasBody && !/^application\/json\s*(;|$)/i.test(req.headers['content-type'] || '')) {
    return res.status(415).json({ error: 'نوع المحتوى غير مقبول' });
  }
  next();
}

module.exports = { securityHeaders, sameOriginOnly, jsonOnly, inlineScriptHashes, policy, isPayPath };
