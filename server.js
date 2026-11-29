require('dotenv').config();
const crypto = require('crypto');
const express = require('express');
const Stripe = require('stripe');
const { securityHeaders, sameOriginOnly, jsonOnly } = require('./security/headers');
const { rateLimit } = require('./security/limits');
const { createAudit } = require('./security/audit');
const { logError } = require('./security/log');

const stripe = Stripe(process.env.STRIPE_SECRET_KEY);
const app = express();

const LINK_SECRET = process.env.LINK_SECRET;
if (!LINK_SECRET) {
  console.error('Missing LINK_SECRET in .env — link signing will fail.');
}

const audit = createAudit({ secret: LINK_SECRET });

app.disable('x-powered-by');
app.set('query parser', 'simple'); // plain strings and lists only, never nested objects
app.use(securityHeaders({ uiDir: process.env.UI_DIR, enforcePayCsp: process.env.CSP_PAY === 'enforce' }));
app.use(sameOriginOnly({ audit }));
app.use(jsonOnly);
app.use(express.json({ limit: '10kb' }));
// Apple Pay domain verification file (express.static hides dot-folders by default).
app.use('/.well-known', express.static('public/.well-known', { dotfiles: 'allow' }));
// UI_DIR serves the new interface (web/out) ahead of the current one; unset keeps the current one.
// public/ still provides icons, the manifest and anything the new build does not replace.
// The customer's pay page is never taken from the new build: it stays public/pay.html.
if (process.env.UI_DIR) {
  const newUi = express.static(process.env.UI_DIR);
  app.use((req, res, next) => (/^\/+pay([./]|%2e|$)/i.test(req.path) ? next() : newUi(req, res, next)));
}
app.use(express.static('public'));

// Staff sign in; each protected route names the permission it needs.
// Customers open and pay their signed links without signing in.
const auth = require('./auth')({ env: process.env, audit });
const limit = (name, perMinute, key) => rateLimit({ name, limit: perMinute, audit, ...(key ? { key } : {}) });
app.get('/session', auth.status);
app.post('/login', limit('login', 10), auth.login);
app.post('/logout', auth.logout);
require('./dashboard')(app, { stripe, requirePermission: auth.requirePermission, limit });

function sign(amountFils, invoiceNumber) {
  return crypto
    .createHmac('sha256', LINK_SECRET)
    .update(`${amountFils}:${invoiceNumber}`)
    .digest('hex');
}

// Checks the signed link; returns { amountFils, invoiceNumber } or null.
function verifyLink(amount, invoiceNumber, sig, amountIsFils) {
  // Lists and objects are refused, so no value can change meaning when converted to text.
  const text = (v) => typeof v === 'string';
  if (!LINK_SECRET || !text(invoiceNumber) || !text(sig) || !(text(amount) || typeof amount === 'number')) return null;
  if (!/^\d{1,20}$/.test(invoiceNumber)) return null;
  const amountFils = amountIsFils
    ? Number(amount)
    : Math.round(parseFloat(amount) * 1000);
  if (!Number.isFinite(amountFils) || amountFils <= 0) return null;
  const expected = Buffer.from(sign(amountFils, invoiceNumber));
  const given = Buffer.from(sig);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  return { amountFils, invoiceNumber };
}

// Every invoice is in Kuwaiti dinars. The currency is never taken from the browser.
const CURRENCY = 'kwd';

// True only if this payment really settled this invoice: right number, currency and full amount.
function paysInvoice(p, { amountFils, invoiceNumber }) {
  return (
    p.status === 'succeeded' &&
    p.currency === CURRENCY &&
    p.amount_received === amountFils &&
    Boolean(p.metadata) &&
    p.metadata.invoiceNumber === invoiceNumber
  );
}

// Stripe is the record of what was paid: collect this invoice's payments and the one that settled it.
// A failed lookup throws. "Could not check" must never be read as "not paid".
async function lookupInvoice(link) {
  const { invoiceNumber } = link;
  const mine = (p) => Boolean(p.metadata) && p.metadata.invoiceNumber === invoiceNumber;
  // The list is up to date but only holds the latest 100 payments.
  const intents = (await stripe.paymentIntents.list({ limit: 100 })).data.filter(mine);
  let paid = intents.find((p) => paysInvoice(p, link));
  if (!paid) {
    // Search reaches older payments but can lag, so re-read whatever only it returns.
    const found = await stripe.paymentIntents.search({
      query: `metadata['invoiceNumber']:'${invoiceNumber}'`,
      limit: 100,
    });
    const older = found.data.filter((p) => !intents.some((known) => known.id === p.id));
    intents.push(...(await Promise.all(older.map((p) => stripe.paymentIntents.retrieve(p.id)))));
    paid = intents.find((p) => paysInvoice(p, link));
  }
  return { paid: paid || null, intents };
}

const REUSABLE = ['requires_payment_method', 'requires_confirmation', 'requires_action'];

// One invoice, one PaymentIntent: Stripe lets a single intent succeed only once.
// Returns { paid: true }, { busy: true } or { clientSecret }.
async function intentForInvoice(link) {
  const { paid, intents } = await lookupInvoice(link);
  if (paid) return { paid: true };

  const same = intents.filter((p) => p.currency === CURRENCY && p.amount === link.amountFils);
  const open = same.filter((p) => REUSABLE.includes(p.status)).sort((a, b) => a.created - b.created);
  // Anything neither reusable nor canceled is still in progress.
  if (same.some((p) => p.status !== 'canceled' && !REUSABLE.includes(p.status))) return { busy: true };
  if (open.length) return { clientSecret: open[0].client_secret };

  // The key makes Stripe return the same intent to repeated or simultaneous requests.
  // It changes only after an intent is canceled, so that a new one can be made.
  const canceled = same.filter((p) => p.status === 'canceled').length;
  const created = await stripe.paymentIntents.create(
    {
      amount: link.amountFils,
      currency: CURRENCY,
      description: `فاتورة كيال رقم ${link.invoiceNumber}`,
      metadata: { invoiceNumber: link.invoiceNumber },
      automatic_payment_methods: { enabled: true },
    },
    { idempotencyKey: `kayal-invoice-${link.invoiceNumber}-${link.amountFils}-${canceled}` }
  );
  // A repeated key replays the first response, so read the current state.
  const now = await stripe.paymentIntents.retrieve(created.id);
  if (paysInvoice(now, link)) return { paid: true };
  if (!REUSABLE.includes(now.status)) return { busy: true };
  return { clientSecret: now.client_secret };
}

// Requests for the same invoice that arrive together share one answer.
const pending = new Map();
function intentOnce(link) {
  const key = `${link.invoiceNumber}:${link.amountFils}`;
  if (!pending.has(key)) {
    pending.set(key, intentForInvoice(link).finally(() => pending.delete(key)));
  }
  return pending.get(key);
}

async function receiptFor(pi) {
  const receipt = {
    paid: true,
    amountFils: pi.amount_received,
    paymentId: pi.id,
    paidAt: pi.created * 1000,
    card: null,
  };
  if (pi.latest_charge) {
    try {
      const charge = await stripe.charges.retrieve(pi.latest_charge);
      receipt.paidAt = charge.created * 1000;
      const c = charge.payment_method_details && charge.payment_method_details.card;
      if (c) receipt.card = { brand: c.brand, last4: c.last4 };
    } catch (err) {
      logError('charge lookup failed', err);
    }
  }
  return receipt;
}

// Merchant-side: turn a KWD amount into a signed link the customer can't tamper with.
app.post('/generate-link', auth.requirePermission('links:create'), limit('generate-link', 30), (req, res) => {
  const amountKwd = Number(req.body && req.body.amount);
  if (!Number.isFinite(amountKwd) || amountKwd <= 0) {
    return res.status(400).json({ error: 'مبلغ غير صالح' });
  }
  const amountFils = Math.round(amountKwd * 1000);
  // Stripe charges KWD only in steps of 10 fils. Refuse here, never round the owner's amount.
  if (Math.abs(amountKwd * 1000 - amountFils) > 1e-6 || amountFils % 10 !== 0 || amountFils === 0) {
    return res.status(400).json({ error: 'المبلغ غير مقبول للدفع: الخانة الثالثة بعد الفاصلة يجب أن تكون صفراً (مثل 1.230)' });
  }
  const invoiceNumber = Date.now().toString().slice(-8);
  const sig = sign(amountFils, invoiceNumber);
  audit('invoice.link_created', { req, user: req.user.name, role: req.user.role, invoice: invoiceNumber, amountFils });
  res.json({ amountFils, invoiceNumber, sig });
});

// Customer page asks: is this invoice already paid?
app.get('/invoice-status', limit('invoice-status', 60), async (req, res) => {
  const link = verifyLink(req.query.amount, req.query.inv, req.query.sig, false);
  if (!link) return res.status(400).json({ error: 'رابط غير صالح' });
  try {
    const { paid: pi } = await lookupInvoice(link);
    if (!pi) return res.json({ paid: false });
    res.json(await receiptFor(pi));
  } catch (err) {
    logError('invoice status failed', err);
    res.status(500).json({ error: 'تعذر التحقق من حالة الفاتورة' });
  }
});

app.post('/create-payment-intent', limit('create-payment-intent', 15), async (req, res) => {
  try {
    const { amount, invoiceNumber, sig } = req.body || {};
    const link = verifyLink(amount, invoiceNumber, sig, true);
    if (!link) {
      return res.status(400).json({ error: 'رابط غير صالح أو تم التلاعب به' });
    }

    // Never charge the same invoice twice.
    const result = await intentOnce(link);
    if (result.paid) {
      return res.status(409).json({ error: 'هذه الفاتورة مدفوعة بالفعل', paid: true });
    }
    if (result.busy) {
      return res.status(409).json({ error: 'توجد عملية دفع جارية لهذه الفاتورة. انتظر قليلاً ثم حدّث الصفحة' });
    }

    res.json({ clientSecret: result.clientSecret });
  } catch (err) {
    logError('payment start failed', err);
    res.status(500).json({ error: 'تعذر بدء الدفع، حاول بعد قليل' });
  }
});

// Apple Pay / Google Pay need this site's domain registered with Stripe.
// The server does it with its own key and reports only the status (never the key).
const WALLET_HOST = process.env.RENDER_EXTERNAL_HOSTNAME || process.env.WALLET_HOST || '';

// Reading never changes anything; registering happens only with change = true.
async function walletDomain(change) {
  if (!WALLET_HOST) return { error: 'no public host on this server' };
  const list = await stripe.paymentMethodDomains.list({ domain_name: WALLET_HOST, limit: 1 });
  let d = list.data[0];
  if (!change) {
    if (!d) return { domain: WALLET_HOST, registered: false };
  } else if (!d) {
    d = await stripe.paymentMethodDomains.create({ domain_name: WALLET_HOST, enabled: true });
  } else {
    if (!d.enabled) d = await stripe.paymentMethodDomains.update(d.id, { enabled: true });
    if (d.apple_pay.status !== 'active') d = await stripe.paymentMethodDomains.validate(d.id);
  }
  return {
    domain: d.domain_name,
    livemode: d.livemode,
    enabled: d.enabled,
    apple_pay: d.apple_pay,
    google_pay: d.google_pay,
  };
}

const walletRoute = (change) => async (req, res) => {
  try {
    const result = await walletDomain(change);
    if (change) audit('wallet.domain_registered', { req, user: req.user.name, role: req.user.role });
    res.json(result);
  } catch (err) {
    logError('wallet domain failed', err);
    res.status(500).json({ error: 'تعذر الوصول إلى إعدادات المحافظ' });
  }
};
app.get('/wallet-status', auth.requirePermission('wallet:manage'), walletRoute(false));
app.post('/wallet-status', auth.requirePermission('wallet:manage'), walletRoute(true));

// Errors answer with a short message: no stack traces and no internal details.
app.use((err, req, res, next) => {
  const status = err.type === 'entity.too.large' ? 413 : err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) logError('request failed', err);
  if (res.headersSent) return next(err);
  res.status(status).json({ error: status === 500 ? 'حدث خطأ' : 'طلب غير صالح' });
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Server running on http://localhost:${port}`));
