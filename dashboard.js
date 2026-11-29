// Read-only figures for the owner's dashboard, taken live from Stripe.
// Only the fields the screen shows are returned: no client secrets, no customer details.
const PERIODS = [7, 30, 90, 365];
const MAX_PAYMENTS = 500;

function row(p) {
  const charge = p.latest_charge && typeof p.latest_charge === 'object' ? p.latest_charge : null;
  const card = charge && charge.payment_method_details && charge.payment_method_details.card;
  return {
    id: p.id,
    invoice: (p.metadata && p.metadata.invoiceNumber) || null,
    status: p.status,
    currency: p.currency,
    amount: p.amount, // Stripe minor units
    received: p.amount_received || 0,
    refunded: (charge && charge.amount_refunded) || 0,
    disputed: Boolean(charge && charge.disputed),
    card: card ? { brand: card.brand, last4: card.last4 } : null,
    created: p.created * 1000,
  };
}

const { logError } = require('./security/log');

module.exports = function dashboardRoutes(app, { stripe, requirePermission, limit, now = Date.now }) {
  const guard = (permission) => [requirePermission(permission), limit(`api:${permission}`, 60)];
  const noStore = (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); };

  app.get('/api/balance', guard('balance:read'), noStore, async (req, res) => {
    try {
      const balance = await stripe.balance.retrieve();
      const money = (list) => (list || []).map(({ amount, currency }) => ({ amount, currency }));
      res.json({ livemode: balance.livemode, available: money(balance.available), pending: money(balance.pending) });
    } catch (err) {
      logError('balance failed', err);
      res.status(502).json({ error: 'balance_unavailable' });
    }
  });

  // Deposits: Stripe's transfers to the bank. No bank account details are returned.
  app.get('/api/payouts', guard('payouts:read'), noStore, async (req, res) => {
    try {
      const page = await stripe.payouts.list({ limit: 50 });
      res.json({
        payouts: page.data.map((p) => ({ id: p.id, amount: p.amount, currency: p.currency, status: p.status, created: p.created * 1000, arrival: p.arrival_date * 1000 })),
      });
    } catch (err) {
      logError('payouts failed', err);
      res.status(502).json({ error: 'payouts_unavailable' });
    }
  });

  app.get('/api/payments', guard('payments:read'), noStore, async (req, res) => {
    const days = Number(req.query.days || 30);
    if (!PERIODS.includes(days)) return res.status(400).json({ error: 'bad_period' });
    try {
      const since = Math.floor(now() / 1000) - days * 86400;
      const payments = [];
      let truncated = false;
      let startingAfter;
      for (;;) {
        const page = await stripe.paymentIntents.list({
          limit: 100,
          created: { gte: since },
          expand: ['data.latest_charge'],
          ...(startingAfter ? { starting_after: startingAfter } : {}),
        });
        payments.push(...page.data.map(row));
        if (!page.has_more || !page.data.length) break;
        if (payments.length >= MAX_PAYMENTS) { truncated = true; break; }
        startingAfter = page.data[page.data.length - 1].id;
      }
      if (payments.some((p) => p.disputed)) {
        const won = new Set((await stripe.disputes.list({ limit: 100 })).data
          .filter((d) => d.status === 'won' || d.status === 'warning_closed').map((d) => d.payment_intent));
        for (const p of payments) if (won.has(p.id)) p.disputed = false;
      }
      res.json({ days, truncated, payments });
    } catch (err) {
      logError('payments failed', err);
      res.status(502).json({ error: 'payments_unavailable' });
    }
  });
};
