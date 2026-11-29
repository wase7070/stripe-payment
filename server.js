require('dotenv').config();
const crypto = require('crypto');
const express = require('express');
const Stripe = require('stripe');

const stripe = Stripe(process.env.STRIPE_SECRET_KEY);
const app = express();

const LINK_SECRET = process.env.LINK_SECRET;
if (!LINK_SECRET) {
  console.error('Missing LINK_SECRET in .env — link signing will fail.');
}

app.use(express.json());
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

// Only the signed-in owner may create links or touch Stripe settings.
// Customers open and pay their signed links without signing in.
const owner = require('./auth')({ password: process.env.OWNER_PASSWORD, secret: LINK_SECRET });
app.get('/session', (req, res) => res.json({ owner: owner.isOwner(req) }));
app.post('/login', owner.login);
app.post('/logout', owner.logout);
require('./dashboard')(app, { stripe, requireOwner: owner.requireOwner });

function sign(amountFils, invoiceNumber) {
  return crypto
    .createHmac('sha256', LINK_SECRET)
    .update(`${amountFils}:${invoiceNumber}`)
    .digest('hex');
}

// Checks the signed link; returns { amountFils, invoiceNumber } or null.
function verifyLink(amount, invoiceNumber, sig, amountIsFils) {
  if (!/^\d{1,20}$/.test(String(invoiceNumber || ''))) return null;
  const amountFils = amountIsFils
    ? Number(amount)
    : Math.round(parseFloat(amount) * 1000);
  if (!Number.isFinite(amountFils) || amountFils <= 0) return null;
  if (!sig || sig !== sign(amountFils, invoiceNumber)) return null;
  return { amountFils, invoiceNumber: String(invoiceNumber) };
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
      console.error('charge lookup failed:', err.message);
    }
  }
  return receipt;
}

// Merchant-side: turn a KWD amount into a signed link the customer can't tamper with.
app.post('/generate-link', owner.requireOwner, (req, res) => {
  const amountKwd = Number(req.body.amount);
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
  res.json({ amountFils, invoiceNumber, sig });
});

// Customer page asks: is this invoice already paid?
app.get('/invoice-status', async (req, res) => {
  const link = verifyLink(req.query.amount, req.query.inv, req.query.sig, false);
  if (!link) return res.status(400).json({ error: 'رابط غير صالح' });
  try {
    const { paid: pi } = await lookupInvoice(link);
    if (!pi) return res.json({ paid: false });
    res.json(await receiptFor(pi));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'تعذر التحقق من حالة الفاتورة' });
  }
});

app.post('/create-payment-intent', async (req, res) => {
  try {
    const { amount, invoiceNumber, sig } = req.body;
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
    console.error(err);
    res.status(500).json({ error: 'تعذر بدء الدفع، حاول بعد قليل' });
  }
});

// Apple Pay / Google Pay need this site's domain registered with Stripe.
// The server does it with its own key and reports only the status (never the key).
const WALLET_HOST = process.env.RENDER_EXTERNAL_HOSTNAME || process.env.WALLET_HOST || '';

async function ensureWalletDomain() {
  if (!WALLET_HOST) return { error: 'no public host on this server' };
  const list = await stripe.paymentMethodDomains.list({ domain_name: WALLET_HOST, limit: 1 });
  let d = list.data[0];
  if (!d) {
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

app.get('/wallet-status', owner.requireOwner, async (req, res) => {
  try {
    res.json(await ensureWalletDomain());
  } catch (err) {
    console.error('wallet domain:', err.message);
    res.status(500).json({ error: err.message });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Server running on http://localhost:${port}`));
