// node --test security/payments.test.js   (real server.js, a controllable fake Stripe, no .env)
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createRequire } = require('module');

const ROOT = path.join(__dirname, '..');
const req = createRequire(path.join(ROOT, 'server.js'));
const stub = (name, exports) => { const id = req.resolve(name); require.cache[id] = { id, filename: id, loaded: true, exports }; };

const world = { intents: [], charges: {}, disputes: [], fail: null, createError: null };
const guard = (name) => { if (world.fail === name) throw new Error(name + ' unavailable'); };
stub('dotenv', { config() {} });
stub('stripe', () => ({
  paymentIntents: {
    list: async () => ({ data: world.intents, has_more: false }),
    search: async () => ({ data: world.intents }),
    retrieve: async (id) => world.intents.find((p) => p.id === id),
    create: async (a) => {
      if (world.createError) throw Object.assign(new Error('x'), { code: world.createError });
      const p = { id: 'pi_new', status: 'requires_payment_method', client_secret: 's', created: 1, amount_received: 0, ...a };
      world.intents.push(p);
      return p;
    },
  },
  charges: { retrieve: async (id) => { guard('charges'); return world.charges[id]; } },
  disputes: { list: async ({ payment_intent } = {}) => { guard('disputes'); return { data: world.disputes.filter((d) => !payment_intent || d.payment_intent === payment_intent) }; } },
  balance: { retrieve: async () => ({ available: [], pending: [] }) },
  payouts: { list: async () => ({ data: [] }) },
  paymentMethodDomains: { list: async () => ({ data: [] }) },
}));

process.chdir(ROOT);
const PORT = String(4900 + crypto.randomInt(90));
Object.assign(process.env, { PORT, LINK_SECRET: 'payments-test-secret', OWNER_PASSWORD: 'payments-test-password', STRIPE_SECRET_KEY: 'sk_test_fake', UI_DIR: path.join(ROOT, 'web/out') });
delete process.env.AUTH_USERS;
delete process.env.INVOICE_MIN_KWD;
delete process.env.INVOICE_MAX_KWD;

let server, cookie;
let visitor = 0;
const B = `http://localhost:${PORT}`;
const call = async (url, body, headers = {}) => {
  const r = await fetch(B + url, { method: body === undefined ? 'GET' : 'POST', headers: { 'cf-connecting-ip': `10.9.${(visitor >> 8) & 255}.${++visitor & 255}`, ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, body: json, text, headers: r.headers };
};

test.before(async () => {
  const express = req('express');
  const listen = express.application.listen;
  express.application.listen = function (...args) { server = listen.apply(this, args); return server; };
  const log = console.log; const error = console.error;
  console.log = () => {}; console.error = () => {};
  req('./server.js');
  console.log = log; console.error = error;
  await new Promise((r) => setTimeout(r, 300));
  cookie = (await call('/login', { password: 'payments-test-password' })).headers.get('set-cookie').split(';')[0];
});
test.after(() => { server.close(); server.closeAllConnections(); });

const make = (amount) => call('/generate-link', { amount });
const status = (l) => call(`/invoice-status?amount=${(l.amountFils / 1000).toFixed(3)}&inv=${l.invoiceNumber}&sig=${l.sig}`);
const start = (l) => call('/create-payment-intent', { amount: l.amountFils, invoiceNumber: l.invoiceNumber, sig: l.sig });
function reset() { world.intents = []; world.charges = {}; world.disputes = []; world.fail = null; world.createError = null; }
function pay(l, { id = 'pi_1', refunded = 0, disputed = false, state = 'succeeded' } = {}) {
  world.intents.push({ id, status: state, currency: 'kwd', amount: l.amountFils, amount_received: state === 'succeeded' ? l.amountFils : 0, created: 1, latest_charge: 'ch_' + id, metadata: { invoiceNumber: l.invoiceNumber } });
  world.charges['ch_' + id] = { created: 2, amount_refunded: refunded, disputed, payment_method_details: { card: { brand: 'visa', last4: '4242' } } };
}

test('refunded and disputed invoices are closed, not paid, and cannot be paid again', async () => {
  const l = (await make(5)).body;
  const cases = [
    ['refunded', { refunded: 5000 }, null], ['partially_refunded', { refunded: 1000 }, null],
    ['disputed', { disputed: true }, 'needs_response'], ['disputed', { disputed: true }, 'lost'],
    ['disputed', { disputed: true }, 'under_review'], ['disputed', { disputed: true }, null],
  ];
  for (const [state, options, disputeStatus] of cases) {
    reset(); pay(l, options);
    if (disputeStatus) world.disputes.push({ payment_intent: 'pi_1', status: disputeStatus });
    const r = (await status(l)).body;
    assert.deepEqual([r.paid, r.closed, r.state], [false, true, state], `${state} ${disputeStatus}`);
    assert.equal(r.card, undefined);
    const again = await start(l);
    assert.equal(again.status, 409);
    assert.equal(again.body.clientSecret, undefined);
    assert.equal(world.intents.length, 1);
  }
  for (const won of ['won', 'warning_closed']) {
    reset(); pay(l, { disputed: true }); world.disputes.push({ payment_intent: 'pi_1', status: won });
    assert.equal((await status(l)).body.paid, true, won);
  }
});

test('a refunded duplicate does not hide the payment that still stands', async () => {
  reset();
  const l = (await make(5)).body;
  pay(l, { id: 'pi_dup', refunded: 5000 });
  pay(l, { id: 'pi_good' });
  const r = (await status(l)).body;
  assert.deepEqual([r.paid, r.paymentId, r.card.last4], [true, 'pi_good', '4242']);
});

test('when refunds or disputes cannot be checked, nothing is shown as paid', async () => {
  const l = (await make(5)).body;
  for (const [broken, options] of [['charges', {}], ['disputes', { disputed: true }]]) {
    reset(); pay(l, options); world.fail = broken;
    const r = await status(l);
    assert.equal(r.status, 500);
    assert.equal(r.body.paid, undefined);
  }
});

test('a processing payment is reported as processing and no second payment starts', async () => {
  reset();
  const l = (await make(5)).body;
  pay(l, { state: 'processing' });
  assert.deepEqual((await status(l)).body, { paid: false, processing: true });
  const again = await start(l);
  assert.equal(again.status, 409);
  assert.equal(world.intents.length, 1);
});

test('amount limits: links that cannot be paid are refused', async () => {
  reset();
  for (const amount of [0.01, 0.1, 0.19]) assert.match((await make(amount)).body.error, /الحد الأدنى \(0\.200/, String(amount));
  for (const amount of [100000, 10000000, 1e20]) assert.match((await make(amount)).body.error, /الحد الأعلى \(99999\.990/, String(amount));
  for (const amount of [0.2, 1, 99999.99]) assert.equal((await make(amount)).status, 200, String(amount));
  const l = (await make(1)).body;
  world.createError = 'amount_too_small';
  const r = await start(l);
  assert.equal(r.status, 400);
  assert.match(r.body.error, /الحد الأدنى للدفع/);
});

test('invoice numbers are random, 12 digits, independent of the clock; old 8-digit links still work', async () => {
  reset();
  const realNow = Date.now;
  Date.now = () => 1_800_000_000_000;
  let numbers;
  try { numbers = await Promise.all(Array.from({ length: 25 }, async () => (await make(1)).body.invoiceNumber)); } finally { Date.now = realNow; }
  assert.equal(new Set(numbers).size, 25);
  assert.ok(numbers.every((n) => /^[1-9]\d{11}$/.test(n)));
  const sig = crypto.createHmac('sha256', 'payments-test-secret').update('1000:59487555').digest('hex');
  assert.equal((await status({ amountFils: 1000, invoiceNumber: '59487555', sig })).status, 200);
});

test('the unused new pay page cannot be reached by any spelling of its address', async () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'web/out/index.html')), true, 'build web/ first');
  assert.equal(fs.readdirSync(path.join(ROOT, 'web/out')).some((n) => /^pay(\.|$)/.test(n)), false);
  const old = fs.readFileSync(path.join(ROOT, 'public/pay.html'), 'utf8').replace(/\r\n/g, '\n');
  for (const url of ['/pay.html', '/%70ay.html', '/p%61y.html', '/pa%79.html', '/%70%61%79%2Ehtml', '//%70ay.html', '/PAY.HTML', '/pay', '/%70ay', '/pay.txt', '/%5Cpay.html', '/%2e/%70ay.html', '/%zz']) {
    const r = await call(url);
    assert.equal(r.text.includes('/_next/'), false, url);
    if (r.status === 200) assert.equal(r.text.replace(/\r\n/g, '\n'), old, url);
  }
  const { isPayPath } = require('./headers');
  for (const p of ['/%70ay.html', '/x/../%70ay.html', '/%zz']) assert.equal(isPayPath(p), true, p);
  for (const p of ['/', '/payments', '/index.html', '/api/payments']) assert.equal(isPayPath(p), false, p);
});

test('dashboard data and totals leave disputed money out; a won dispute counts again', async () => {
  reset();
  const l = (await make(5)).body;
  pay(l, { id: 'pi_open', disputed: true });
  pay(l, { id: 'pi_won', disputed: true });
  pay(l, { id: 'pi_ok' });
  for (const p of world.intents) { p.latest_charge = world.charges['ch_' + p.id]; }
  world.disputes.push({ payment_intent: 'pi_open', status: 'needs_response' }, { payment_intent: 'pi_won', status: 'won' });
  const rows = (await call('/api/payments?days=7')).body.payments;
  assert.deepEqual(rows.map((r) => r.disputed), [true, false, false]);
  const ts = req(path.join(ROOT, 'web/node_modules/typescript'));
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(ROOT, 'web/lib/payments.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { module, exports: module.exports, require, Date });
  const totals = module.exports.summarise(rows, 'kwd');
  assert.deepEqual([totals.collected, totals.paidCount], [10000, 2]);
  assert.equal(module.exports.daily(rows, 'kwd', 7, rows[0].created).reduce((s, d) => s + d.total, 0), 10000);
});

test('customer page: closed and processing invoices show a message, never a receipt or a card form', async () => {
  const code = fs.readFileSync(path.join(ROOT, 'public/checkout.js'), 'utf8');
  async function open(replies, { saved, submit, intent } = {}) {
    const els = {}, text = { textContent: 'هذا الرابط غير صالح' };
    const el = (id) => els[id] || (els[id] = { hidden: true, textContent: '', disabled: false, handlers: {}, addEventListener(t, f) { this.handlers[t] = f; }, querySelector: () => text });
    const store = new Map(saved ? [['kayal_paid_1', JSON.stringify(saved)]] : []);
    let mounted = false;
    const queue = [...replies];
    const context = {
      document: { getElementById: el }, location: { hostname: 'x', search: '?amount=1.000&sig=a&inv=1' }, URLSearchParams, console,
      localStorage: { getItem: (k) => store.get(k) || null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
      fetch: async () => { const r = queue.shift(); return { json: async () => r }; },
      Stripe: () => ({ elements: () => ({ create: () => ({ mount() { mounted = true; } }) }), confirmCardPayment: async () => ({ paymentIntent: intent }) }),
    };
    vm.runInNewContext(code, context);
    await new Promise((r) => setTimeout(r, 20));
    if (submit) await els['payment-form'].handlers.submit({ preventDefault() {} });
    const visible = ['pay-view', 'paid-view', 'invalid-view'].filter((v) => els[v] && !els[v].hidden);
    return { visible, text: text.textContent, saved: store.size, mounted };
  }
  for (const [state, word] of [['refunded', 'استُرد مبلغ'], ['partially_refunded', 'استُرد جزء'], ['disputed', 'اعتراض']]) {
    const r = await open([{ paid: false, closed: true, state }], { saved: { paid: true } });
    assert.deepEqual([r.visible, r.saved, r.mounted], [['invalid-view'], 0, false], state);
    assert.ok(r.text.includes(word));
  }
  const waiting = await open([{ paid: false, processing: true }]);
  assert.deepEqual([waiting.visible, waiting.mounted], [['invalid-view'], false]);
  const afterPay = await open([{ paid: false }, { clientSecret: 's' }], { submit: true, intent: { status: 'processing' } });
  assert.deepEqual(afterPay.visible, ['invalid-view']);
  assert.ok(afterPay.text.includes('لا تُعد المحاولة'));
  const refundedWhilePaying = await open([{ paid: false }, { paid: true, error: 'x' }, { paid: false, closed: true, state: 'refunded' }], { submit: true });
  assert.deepEqual(refundedWhilePaying.visible, ['invalid-view']);
  const normal = await open([{ paid: false }]);
  assert.deepEqual([normal.visible, normal.mounted], [['pay-view'], true]);
  const paid = await open([{ paid: true, amountFils: 1000 }]);
  assert.deepEqual(paid.visible, ['paid-view']);
});
