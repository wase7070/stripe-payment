// Test only: preloaded before server.js. No .env is read and Stripe is never contacted.
const path = require('path');
const { createRequire } = require('module');
const req = createRequire(path.join(__dirname, '..', 'server.js'));
const stub = (name, exports) => { const id = req.resolve(name); require.cache[id] = { id, filename: id, loaded: true, exports }; };
stub('dotenv', { config() {} });
const empty = async () => ({ data: [], has_more: false });
stub('stripe', () => ({
  paymentIntents: {
    list: empty,
    search: empty,
    // The amount 13.000 makes Stripe "fail" with secrets in the message, to prove they are masked.
    create: async (a) => {
      if (a.amount === 13000) throw Object.assign(new Error('bad key sk_live_ABCDEF123456 pi_1_secret_ZZZ999 buyer@example.com 4242424242424242'), { type: 'StripeAuthenticationError' });
      return { id: 'pi_x' };
    },
    retrieve: async () => ({ status: 'requires_payment_method', client_secret: 'pi_x_secret_NEVERLOG', metadata: {} }),
  },
  charges: { retrieve: async () => ({}) },
  balance: { retrieve: async () => ({ livemode: false, available: [], pending: [] }) },
  payouts: { list: empty },
  paymentMethodDomains: {
    list: async () => ({ data: [] }),
    create: async () => ({ domain_name: 'x', livemode: false, enabled: true, apple_pay: { status: 'active' }, google_pay: {} }),
  },
}));
