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
app.use(express.static('public'));

// Only the signed-in owner may create links or touch Stripe settings.
// Customers open and pay their signed links without signing in.
const owner = require('./auth')({ password: process.env.OWNER_PASSWORD, secret: LINK_SECRET });
app.get('/session', (req, res) => res.json({ owner: owner.isOwner(req) }));
app.post('/login', owner.login);
app.post('/logout', owner.logout);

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

// Stripe is the record of what was paid: look for a succeeded payment for this invoice.
async function findPaidIntent(link) {
  const { invoiceNumber } = link;
  const recent = await stripe.paymentIntents.list({ limit: 100 });
  let pi = recent.data.find((p) => paysInvoice(p, link));
  if (!pi) {
    try {
      const found = await stripe.paymentIntents.search({
        query: `metadata['invoiceNumber']:'${invoiceNumber}' AND status:'succeeded'`,
        limit: 100,
      });
      pi = found.data.find((p) => paysInvoice(p, link));
    } catch (err) {
      console.error('search failed:', err.message);
    }
  }
  return pi || null;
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
  const invoiceNumber = Date.now().toString().slice(-8);
  const sig = sign(amountFils, invoiceNumber);
  res.json({ amountFils, invoiceNumber, sig });
});

// Customer page asks: is this invoice already paid?
app.get('/invoice-status', async (req, res) => {
  const link = verifyLink(req.query.amount, req.query.inv, req.query.sig, false);
  if (!link) return res.status(400).json({ error: 'رابط غير صالح' });
  try {
    const pi = await findPaidIntent(link);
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
    const already = await findPaidIntent(link);
    if (already) {
      return res.status(409).json({ error: 'هذه الفاتورة مدفوعة بالفعل', paid: true });
    }

    const paymentIntent = await stripe.paymentIntents.create({
      amount: link.amountFils,
      currency: CURRENCY,
      description: `فاتورة كيال رقم ${link.invoiceNumber}`,
      metadata: { invoiceNumber: link.invoiceNumber },
      automatic_payment_methods: { enabled: true },
    });

    res.json({ clientSecret: paymentIntent.client_secret });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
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
