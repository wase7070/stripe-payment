// node --test security/security.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const { hashPassword, verifyPassword, parse } = require('./password');
const totp = require('./totp');
const { parseUsers, loadAccounts } = require('./users');
const { ROLES, can } = require('./roles');
const sessionStore = require('./sessions');
const { redact } = require('./log');
const { verifyAudit } = require('./audit');

const ROOT = path.join(__dirname, '..');
const LINK_SECRET = 'test-link-secret-' + crypto.randomBytes(12).toString('hex');
const PASSWORD = crypto.randomBytes(15).toString('base64'); // throwaway, per run
const NAMES = { boss: 'admin', boss2: 'admin', boss3: 'admin', boss4: 'admin', worker: 'employee', victim: 'employee', target: 'employee' };
const secrets = Object.fromEntries(Object.keys(NAMES).map((n) => [n, totp.newSecret()]));
let AUTH_USERS;

const code = (name, drift = 0) => totp.codeAt(totp.base32Decode(secrets[name]), Math.floor(Date.now() / 30000) + drift);

async function startServer(env) {
  const port = 4100 + crypto.randomInt(800);
  let output = '';
  const child = spawn(process.execPath, ['-r', './security/test-stubs.js', 'server.js'], {
    cwd: ROOT,
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PORT: String(port), STRIPE_SECRET_KEY: 'sk_test_fake', LINK_SECRET, WALLET_HOST: 'x', ...env },
  });
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  const base = `http://localhost:${port}`;
  for (let i = 0; ; i++) {
    try { await fetch(base + '/session'); break; } catch (e) {
      if (i > 100) throw new Error('server did not start\n' + output);
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  let ip = 0;
  async function call(url, { method, body, raw, headers = {}, from, cookie } = {}) {
    const res = await fetch(base + url, {
      method: method || (body !== undefined || raw !== undefined ? 'POST' : 'GET'),
      redirect: 'manual',
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        'cf-connecting-ip': from || `10.0.0.${++ip % 250}`,
        ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : raw,
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, headers: res.headers, text, body: json, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
  }
  const signIn = async (name, extra = {}) => call('/login', { body: { username: name, password: PASSWORD, code: code(name) }, ...extra });
  return { base, call, signIn, output: () => output, stop: () => child.kill() };
}

test.before(async () => {
  const users = [];
  for (const [name, role] of Object.entries(NAMES)) users.push({ name, role, password: await hashPassword(PASSWORD), totp: secrets[name] });
  AUTH_USERS = Buffer.from(JSON.stringify(users)).toString('base64');
});

/* ───────── units ───────── */

test('argon2id: published RFC 9106 vector, strong parameters, strict verification', async () => {
  const key = crypto.argon2Sync('argon2id', { message: Buffer.alloc(32, 1), nonce: Buffer.alloc(16, 2), secret: Buffer.alloc(8, 3), associatedData: Buffer.alloc(12, 4), parallelism: 4, tagLength: 32, memory: 32, passes: 3 });
  assert.equal(key.toString('hex'), '0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659');
  const a = await hashPassword(PASSWORD);
  const b = await hashPassword(PASSWORD);
  assert.match(a, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  assert.notEqual(a, b, 'a new salt each time');
  assert.equal(await verifyPassword(PASSWORD, a), true);
  assert.equal(await verifyPassword(PASSWORD + 'x', a), false);
  assert.equal(parse(a.replace('argon2id', 'argon2i')), null);
  assert.equal(parse(a.replace('m=19456', 'm=1024')), null);
  assert.equal(parse(a.replace('t=2', 't=1')), null);
  await assert.rejects(hashPassword('short'));
  await assert.rejects(hashPassword('x'.repeat(129)));
});

test('one-time codes: RFC 6238 vectors, small drift only, no reuse', () => {
  const key = Buffer.from('12345678901234567890');
  for (const [seconds, expected] of [[59, '94287082'], [1111111109, '07081804'], [1234567890, '89005924'], [2000000000, '69279037']]) {
    assert.equal(totp.codeAt(key, Math.floor(seconds / 30), 8), expected);
  }
  const secret = totp.base32Encode(key);
  const now = 1_800_000_000_000;
  const step = Math.floor(now / 30000);
  assert.equal(totp.verifyCode(secret, totp.codeAt(key, step), -1, now), step);
  assert.equal(totp.verifyCode(secret, totp.codeAt(key, step - 1), -1, now), step - 1);
  assert.equal(totp.verifyCode(secret, totp.codeAt(key, step - 2), -1, now), null);
  assert.equal(totp.verifyCode(secret, totp.codeAt(key, step), step, now), null, 'replay refused');
  for (const bad of ['', '12345', '1234567', 'abcdef', undefined, ['123456']]) assert.equal(totp.verifyCode(secret, bad, -1, now), null);
});

test('account settings: weak or broken configuration disables sign-in and never falls back', () => {
  const users = JSON.parse(Buffer.from(AUTH_USERS, 'base64'));
  const broken = [
    'not json', '[]',
    JSON.stringify([{ ...users[0], totp: undefined }]),
    JSON.stringify([{ ...users[0], password: 'plaintext-password' }]),
    JSON.stringify([{ ...users[0], role: 'superuser' }]),
    JSON.stringify([users[0], users[0]]),
    JSON.stringify([users.find((u) => u.role === 'employee')]),
  ];
  for (const value of broken) {
    const logs = [];
    assert.equal(loadAccounts({ AUTH_USERS: value, OWNER_PASSWORD: 'a-long-legacy-password' }, (m) => logs.push(m)).mode, 'disabled', value.slice(0, 40));
    assert.equal(logs.join().includes(users[0].totp), false);
  }
  assert.equal(parseUsers(AUTH_USERS).size, Object.keys(NAMES).length);
  assert.equal(loadAccounts({ OWNER_PASSWORD: 'short' }, () => {}).mode, 'disabled');
});

test('roles: employees may only create invoices; unknown roles and permissions are refused', () => {
  assert.deepEqual([...ROLES.employee], ['links:create']);
  for (const p of ROLES.admin) assert.equal(can('admin', p), true);
  for (const [role, p] of [['employee', 'balance:read'], ['employee', 'wallet:manage'], ['guest', 'links:create'], ['__proto__', 'links:create'], ['constructor', 'x'], ['admin', 'unknown:permission']]) {
    assert.equal(can(role, p), false, `${role} ${p}`);
  }
});

test('sessions expire when idle and absolutely, and are limited per user', () => {
  let clock = 0;
  const store = sessionStore({ idleMs: 1000, maxMs: 5000, now: () => clock });
  const start = (cookie) => {
    let set;
    store.start({ headers: cookie ? { cookie } : {} }, { setHeader: (k, v) => { set = v; } }, { name: 'u', role: 'admin' });
    return set.split(';')[0];
  };
  const get = (cookie) => store.get({ headers: { cookie } });
  const one = start();
  clock = 900; assert.ok(get(one));
  clock = 1800; assert.ok(get(one), 'activity extends the idle timer');
  clock = 2900; assert.equal(get(one), null, 'idle');
  clock = 10000;
  const two = start();
  for (clock = 10900; clock <= 14500; clock += 900) assert.ok(get(two));
  clock = 15100; assert.equal(get(two), null, 'absolute limit even while active');
  const many = Array.from({ length: 8 }, () => start());
  assert.equal(store.size(), 5);
  assert.equal(get(many[0]), null);
  assert.ok(get(many[7]));
});

test('script hashes match what a browser computes, with either line ending', () => {
  const { inlineScriptHashes } = require('./headers');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'kayal-csp-'));
  const file = path.join(dir, 'a.html');
  fs.writeFileSync(file, '<script>\r\nlet a = 1;\r\n</script>');
  assert.deepEqual(inlineScriptHashes([file]), [`'sha256-${crypto.createHash('sha256').update('\nlet a = 1;\n').digest('base64')}'`]);
});

test('log masking removes secrets and prevents forged lines', () => {
  const dirty = 'key sk_live_AAAA rk_test_BBBB whsec_CCCC pi_1_secret_DDDD password=hunter2 sig=' + 'a'.repeat(64)
    + ' $argon2id$v=19$abc postgresql://u:p@host/db me@example.com 4242 4242 4242 4242\n{"audit":1}';
  const clean = redact(dirty);
  for (const secret of ['AAAA', 'BBBB', 'CCCC', 'DDDD', 'hunter2', 'aaaaaaaaaaaaaaaaaaaa', 'argon2id$v', 'u:p@host', 'me@example', '4242 4242']) assert.equal(clean.includes(secret), false, secret);
  assert.equal(clean.includes('\n'), false);
});

/* ───────── the running server ───────── */

test('sign-in with MFA, sessions, roles, CSRF, headers, uploads and logs', async (t) => {
  const s = await startServer({ AUTH_USERS });
  t.after(s.stop);
  const used = [];

  await t.test('every factor is required and failures look identical', async () => {
    const tries = [
      { username: 'boss', password: PASSWORD },
      { username: 'boss', password: PASSWORD, code: '000000' === code('boss') ? '000001' : '000000' },
      { username: 'boss', password: 'wrong-password-123', code: code('boss') },
      { username: 'nobody', password: PASSWORD, code: code('boss') },
      { username: ['boss'], password: [PASSWORD], code: code('boss') },
    ];
    const results = [];
    for (const body of tries) results.push(await s.call('/login', { body }));
    assert.deepEqual([...new Set(results.map((r) => `${r.status} ${r.text}`))].length, 1);
    assert.equal(results[0].status, 401);
    assert.equal(results.some((r) => r.cookie), false);
  });

  let boss;
  await t.test('session cookie is protected, new at sign-in, and one-time codes cannot be replayed', async () => {
    const planted = 'kayal_session=' + 'A'.repeat(43);
    const body = { username: 'boss', password: PASSWORD, code: code('boss') };
    const r = await s.call('/login', { body, cookie: planted });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('set-cookie'), /^kayal_session=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=43200$/);
    assert.notEqual(r.cookie, planted);
    assert.equal((await s.call('/api/balance', { cookie: planted })).status, 401, 'planted cookie is not adopted');
    assert.equal((await s.call('/login', { body })).status, 401, 'same code again');
    boss = r.cookie;
    used.push(r.cookie.split('=')[1]);
    const secure = await s.signIn('boss2', { headers: { 'x-forwarded-proto': 'https' } });
    assert.match(secure.headers.get('set-cookie'), /^__Host-kayal_session=.*; Secure$/);
  });

  await t.test('signing out revokes the session on the server', async () => {
    const r = await s.signIn('boss3');
    assert.equal((await s.call('/api/balance', { cookie: r.cookie })).status, 200);
    await s.call('/logout', { method: 'POST', cookie: r.cookie });
    assert.equal((await s.call('/api/balance', { cookie: r.cookie })).status, 401, 'a copied cookie is dead');
  });

  const ADMIN_ONLY = [['/api/balance'], ['/api/payments?days=30'], ['/api/payouts'], ['/wallet-status'], ['/wallet-status', { method: 'POST' }]];
  await t.test('access matrix is enforced by the server: visitor, employee, administrator', async () => {
    const worker = (await s.signIn('worker')).cookie;
    for (const [url, options] of ADMIN_ONLY) {
      assert.equal((await s.call(url, { ...options })).status, 401, `visitor ${url}`);
      assert.equal((await s.call(url, { ...options, cookie: worker })).status, 403, `employee ${url}`);
      assert.equal((await s.call(url, { ...options, cookie: boss })).status, 200, `admin ${url}`);
    }
    assert.equal((await s.call('/generate-link', { body: { amount: 1 } })).status, 401);
    assert.equal((await s.call('/generate-link', { body: { amount: 1 }, cookie: worker })).status, 200);
    const me = (await s.call('/session', { cookie: worker })).body;
    assert.deepEqual([me.role, me.permissions], ['employee', ['links:create']]);
    // A client cannot promote itself.
    assert.equal((await s.call('/api/balance?role=admin', { cookie: worker, headers: { 'x-role': 'admin' } })).status, 403);
  });

  await t.test('no route is public by accident', () => {
    const source = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8') + fs.readFileSync(path.join(ROOT, 'dashboard.js'), 'utf8');
    const PUBLIC = ['get /session', 'post /login', 'post /logout', 'get /invoice-status', 'post /create-payment-intent'];
    const routes = [...source.matchAll(/app\.(get|post|put|patch|delete|all)\('([^']+)',([^\n]*)/g)];
    assert.ok(routes.length >= 11);
    for (const [, method, route, rest] of routes) {
      if (!PUBLIC.includes(`${method} ${route}`)) assert.match(rest, /requirePermission\(|guard\('/, `${method} ${route} has no permission check`);
    }
  });

  await t.test('there is no password reset or registration to abuse', async () => {
    for (const url of ['/reset', '/reset-password', '/forgot-password', '/register', '/signup', '/users', '/api/users']) {
      assert.equal((await s.call(url, { body: { username: 'boss' }, cookie: boss })).status, 404, url);
    }
  });

  await t.test('requests from other sites are refused and no CORS is offered', async () => {
    for (const headers of [{ Origin: 'https://evil.example' }, { Origin: 'null' }, { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' }]) {
      assert.equal((await s.call('/generate-link', { body: { amount: 1 }, cookie: boss, headers })).status, 403, JSON.stringify(headers));
      assert.equal((await s.call('/api/balance', { cookie: boss, headers })).status, 403);
    }
    assert.equal((await s.call('/generate-link', { body: { amount: 1 }, cookie: boss, headers: { Origin: s.base, 'Sec-Fetch-Site': 'same-origin' } })).status, 200);
    const preflight = await s.call('/generate-link', { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } });
    assert.equal(preflight.headers.get('access-control-allow-origin'), null);
    // A customer opening a link from WhatsApp or e-mail is not blocked.
    assert.equal((await s.call('/pay.html?amount=1.000&inv=1&sig=x', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 200);
  });

  await t.test('uploads, other content types, large and malformed bodies are refused safely', async () => {
    const send = (type, raw) => s.call('/generate-link', { raw, headers: { 'Content-Type': type }, cookie: boss });
    assert.equal((await send('multipart/form-data; boundary=x', '--x\r\nContent-Disposition: form-data; name="f"; filename="a.exe"\r\n\r\nMZ\r\n--x--')).status, 415);
    assert.equal((await send('application/x-www-form-urlencoded', 'amount=1')).status, 415);
    assert.equal((await send('text/plain', '{"amount":1}')).status, 415);
    assert.equal((await send('application/json', JSON.stringify({ amount: 1, x: 'a'.repeat(20000) }))).status, 413);
    const bad = await send('application/json', '{bad');
    assert.equal(bad.status, 400);
    assert.equal(/at |node_modules|SyntaxError|server\.js/.test(bad.text), false);
  });

  await t.test('signed links: no guessing, swapping or injection (IDOR)', async () => {
    const a = (await s.call('/generate-link', { body: { amount: 1 }, cookie: boss })).body;
    const status = (q) => s.call('/invoice-status?' + q);
    assert.equal((await status(`amount=1.000&inv=${a.invoiceNumber}&sig=${a.sig}`)).status, 200);
    for (const q of [
      `amount=1.000&inv=${Number(a.invoiceNumber) + 1}&sig=${a.sig}`, `amount=2.000&inv=${a.invoiceNumber}&sig=${a.sig}`,
      `amount=1.000&inv=${a.invoiceNumber}&sig=${a.sig.slice(0, -1)}`, `amount=1.000&inv=${a.invoiceNumber}`,
      `amount=1.000&inv=${a.invoiceNumber}&inv=${a.invoiceNumber}&sig=${a.sig}`, `amount=1.000&inv=${a.invoiceNumber}&sig=${a.sig}&sig=${a.sig}`,
      `amount=1.000&inv=${encodeURIComponent("1' OR status:'succeeded")}&sig=${a.sig}`,
    ]) assert.equal((await status(q)).status, 400, q);
    assert.equal((await s.call('/create-payment-intent', { body: { amount: 1000, invoiceNumber: [a.invoiceNumber], sig: a.sig } })).status, 400);
    used.push(a.sig);
    const boom = (await s.call('/generate-link', { body: { amount: 13 }, cookie: boss })).body;
    const failed = await s.call('/create-payment-intent', { body: { amount: 13000, invoiceNumber: boom.invoiceNumber, sig: boom.sig } });
    assert.equal(failed.status, 500);
    assert.equal(/sk_live|secret|example\.com/.test(failed.text), false);
  });

  await t.test('security headers', async () => {
    const home = await s.call('/', { headers: { 'x-forwarded-proto': 'https' } });
    const csp = home.headers.get('content-security-policy');
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /script-src 'self'( 'sha256-[A-Za-z0-9+/=]+')+;/);
    assert.equal(/script-src[^;]*'unsafe-(inline|eval)'/.test(csp), false);
    assert.equal(home.headers.get('strict-transport-security'), 'max-age=31536000');
    assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(home.headers.get('x-frame-options'), 'DENY');
    assert.ok(home.headers.get('referrer-policy'));
    assert.equal(home.headers.get('x-powered-by'), null);
    assert.equal(home.headers.get('access-control-allow-origin'), null);
    const api = await s.call('/api/balance', { cookie: boss });
    assert.equal(api.headers.get('cache-control'), 'no-store');
    const pay = await s.call('/pay.html');
    assert.match(pay.headers.get('content-security-policy-report-only'), /js\.stripe\.com/);
    assert.match(pay.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  });

  await t.test('plain HTTP is redirected, and changes over HTTP are refused', async () => {
    const r = await s.call('/pay.html?amount=1.000', { headers: { 'x-forwarded-proto': 'http' } });
    assert.equal(r.status, 308);
    assert.match(r.headers.get('location'), /^https:\/\/.+\/pay\.html\?amount=1\.000$/);
    assert.equal((await s.call('/login', { body: {}, headers: { 'x-forwarded-proto': 'http' } })).status, 403);
  });

  await t.test('lockout: five wrong tries, even in parallel, then correct details are refused too', async () => {
    const attacker = '203.0.113.9';
    const burst = await Promise.all(Array.from({ length: 9 }, () => s.call('/login', { body: { username: 'victim', password: 'guess-guess-guess', code: '000000' }, from: attacker })));
    assert.equal(burst.filter((r) => r.status === 401).length, 5);
    assert.equal(burst.filter((r) => r.status === 429).length, 4);
    assert.equal((await s.signIn('victim', { from: attacker })).status, 429);
    assert.equal((await s.signIn('victim', { from: '203.0.113.10' })).status, 200, 'the real user elsewhere is not locked yet');
  });

  await t.test('an account attacked from many addresses is locked', async () => {
    for (let i = 0; i < 20; i++) await s.call('/login', { body: { username: 'target', password: 'guess-guess-guess', code: '000000' }, from: `198.51.100.${i}` });
    assert.equal((await s.signIn('target', { from: '192.0.2.1' })).status, 429);
  });

  await t.test('rate limits per visitor', async () => {
    const from = '192.0.2.50';
    const login = [];
    for (let i = 0; i < 12; i++) login.push((await s.call('/login', { body: { username: `x${i}`, password: 'y' }, from })).status);
    assert.equal(login.filter((c) => c === 429).length, 2);
    const pay = [];
    for (let i = 0; i < 17; i++) pay.push((await s.call('/create-payment-intent', { body: {}, from })).status);
    assert.equal(pay.filter((c) => c === 429).length, 2);
  });

  await t.test('logs hold no credentials, and the audit chain detects tampering', async () => {
    await new Promise((r) => setTimeout(r, 200));
    const out = s.output();
    for (const secret of [PASSWORD, ...Object.values(secrets), ...used, LINK_SECRET, AUTH_USERS, '$argon2id', 'guess-guess-guess', 'sk_live_ABCDEF', 'secret_ZZZ999', 'NEVERLOG', 'buyer@example.com', '4242424242424242', '203.0.113.9']) {
      assert.equal(out.includes(secret), false, 'found in logs: ' + secret.slice(0, 12));
    }
    const lines = out.split('\n').filter((l) => l.startsWith('{"audit":1'));
    const events = new Set(lines.map((l) => JSON.parse(l).event));
    for (const e of ['auth.failed', 'auth.signed_in', 'auth.signed_out', 'auth.locked', 'authz.denied', 'invoice.link_created', 'csrf.rejected', 'ratelimit.reached', 'wallet.domain_registered']) assert.ok(events.has(e), e);
    assert.equal(verifyAudit(lines, LINK_SECRET), true);
    const edited = [...lines];
    edited[2] = edited[2].replace(/"event":"[^"]+"/, '"event":"auth.signed_in_x"');
    assert.equal(verifyAudit(edited, LINK_SECRET), false);
    assert.equal(verifyAudit(lines.filter((_, i) => i !== 3), LINK_SECRET), false, 'a removed line shows');
  });
});

test('existing owner password keeps working until accounts are set up; the pay CSP can be enforced', async (t) => {
  const s = await startServer({ OWNER_PASSWORD: 'legacy-owner-password', CSP_PAY: 'enforce' });
  t.after(s.stop);
  assert.equal((await s.call('/session')).body.accounts, false);
  const r = await s.call('/login', { body: { password: 'legacy-owner-password' } });
  assert.equal(r.status, 200);
  assert.equal((await s.call('/api/balance', { cookie: r.cookie })).status, 200);
  const pay = await s.call('/pay.html');
  assert.match(pay.headers.get('content-security-policy'), /script-src 'self'.*js\.stripe\.com/);
  // Found in a browser: Stripe's card field needs the font stylesheet to be fetchable.
  assert.match(pay.headers.get('content-security-policy'), /connect-src[^;]*https:\/\/fonts\.googleapis\.com/);
  assert.equal(pay.headers.get('content-security-policy-report-only'), null);
});

test('with nothing configured, nobody can sign in', async (t) => {
  const s = await startServer({});
  t.after(s.stop);
  assert.equal((await s.call('/login', { body: { password: '' } })).status, 503);
  assert.equal((await s.call('/generate-link', { body: { amount: 1 } })).status, 401);
});

/* ───────── the source ───────── */

test('XSS sinks are limited to reviewed constants', () => {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'public', 'web'], { cwd: ROOT }).toString().split('\n').filter((f) => /\.(js|ts|tsx|html)$/.test(f));
  const found = [];
  for (const f of files) {
    for (const m of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/dangerouslySetInnerHTML|\binnerHTML\b|insertAdjacentHTML|document\.write|\beval\(|new Function\(/g)) found.push(`${f}:${m[0]}`);
  }
  assert.deepEqual(found.sort(), ['public/wallets.js:innerHTML', 'public/wallets.js:innerHTML', 'web/app/layout.tsx:dangerouslySetInnerHTML']);
});

test('no secrets in files that git would publish; .env is ignored', () => {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT }).toString().split('\n').filter((f) => f && !/package-lock\.json$|\.png$|merchantid|security\.test\.js$|test-stubs\.js$|\.test\.js$/.test(f));
  const pattern = /(sk|rk)_(live|test)_[A-Za-z0-9]{20,}|whsec_[A-Za-z0-9]{20,}|(LINK_SECRET|OWNER_PASSWORD|AUTH_USERS)\s*=\s*[A-Za-z0-9+/=]{12,}|postgres(ql)?:\/\/[^\s'":]+:[^\s'"@]{12,}@[a-z0-9.-]+\.[a-z]{2,}|\$argon2id\$v=19\$m=\d+,t=\d+,p=\d\$[A-Za-z0-9+/]{16,}\$/;
  assert.deepEqual(files.filter((f) => pattern.test(fs.readFileSync(path.join(ROOT, f), 'utf8'))), []);
  assert.equal(execFileSync('git', ['check-ignore', '.env'], { cwd: ROOT }).toString().trim(), '.env');
});
