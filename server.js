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
app.use(express.static('public'));

function sign(amountFils) {
  return crypto
    .createHmac('sha256', LINK_SECRET)
    .update(String(amountFils))
    .digest('hex');
}

// Merchant-side: turn a KWD amount into a signed link the customer can't tamper with.
app.post('/generate-link', (req, res) => {
  const amountKwd = Number(req.body.amount);
  if (!Number.isFinite(amountKwd) || amountKwd <= 0) {
    return res.status(400).json({ error: 'مبلغ غير صالح' });
  }
  const amountFils = Math.round(amountKwd * 1000);
  const sig = sign(amountFils);
  res.json({ amountFils, sig });
});

// Create a PaymentIntent. amount is in the smallest currency unit
// (e.g. fils for KWD, so 1.500 KWD = 1500).
app.post('/create-payment-intent', async (req, res) => {
  try {
    const { amount, sig, currency } = req.body;
    const amountFils = Number(amount);
    if (!Number.isFinite(amountFils) || amountFils <= 0) {
      return res.status(400).json({ error: 'مبلغ غير صالح' });
    }
    if (!sig || sig !== sign(amountFils)) {
      return res.status(400).json({ error: 'رابط غير صالح أو تم التلاعب به' });
    }

    const paymentIntent = await stripe.paymentIntents.create({
      amount: amountFils,
      currency: currency || 'kwd',
      // No name/email/address collected or required.
      automatic_payment_methods: { enabled: true },
    });

    res.json({ clientSecret: paymentIntent.client_secret });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Server running on http://localhost:${port}`));
