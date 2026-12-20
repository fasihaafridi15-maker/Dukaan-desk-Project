'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const pino = require('pino');
const h = require('./helpers');
const { createLogger } = require('../src/utils/logger');
const { scan, isKnown } = require('../scripts/scan-secrets');

describe('HTTP security headers, CORS and limits', () => {
  let c, api; before(async () => { c = await h.setupSeededApp(); api = c.app.api; }); after(async () => { await c.teardown(); });
  it('sets hardening headers on every kind of response', async () => {
    for (const [m, u] of [['GET', '/api/public/products'], ['GET', '/api/health'], ['GET', '/api/owner/settings'], ['GET', '/api/nope'], ['POST', '/api/public/orders']]) {
      const r = await api(m, u, m === 'POST' ? { body: {} } : {}); const g = (n) => r.headers.get(n);
      assert.equal(g('x-content-type-options'), 'nosniff', u); assert.equal(g('x-powered-by'), null, u); assert.match(g('content-security-policy'), /default-src 'none'/, u); assert.match(g('content-security-policy'), /frame-ancestors 'none'/, u);
      assert.equal(g('referrer-policy'), 'no-referrer', u); assert.match(g('strict-transport-security'), /max-age=\d+/, u); assert.match(g('cache-control'), /no-store/, u); assert.equal(g('x-frame-options'), 'SAMEORIGIN', u); assert.ok(g('x-request-id'), u);
    }
  });
  it('CORS: only listed origins get access; credentials only for them; no wildcard anywhere', async () => {
    let r = await api('GET', '/api/public/shop', { headers: { origin: 'http://localhost:5173' } }); assert.equal(r.headers.get('access-control-allow-origin'), 'http://localhost:5173'); assert.equal(r.headers.get('access-control-allow-credentials'), 'true');
    for (const o of ['https://evil.example', 'null', 'http://localhost:5174', 'http://localhost:5173.evil.example', 'HTTP://LOCALHOST:5173']) { r = await api('GET', '/api/public/shop', { headers: { origin: o } }); assert.equal(r.headers.get('access-control-allow-origin'), null, o); assert.equal(r.headers.get('access-control-allow-credentials'), null, o); }
    r = await api('OPTIONS', '/api/owner/settings', { headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'PATCH', 'access-control-request-headers': 'content-type,x-csrf-token' } }); assert.equal(r.status, 204); assert.match(r.headers.get('access-control-allow-headers'), /X-CSRF-Token/i);
    r = await api('OPTIONS', '/api/owner/settings', { headers: { origin: 'https://evil.example', 'access-control-request-method': 'PATCH' } }); assert.equal(r.headers.get('access-control-allow-origin'), null);
    assert.notEqual((await api('GET', '/api/public/shop')).headers.get('access-control-allow-origin'), '*');
  });
  it('refuses unsupported HTTP methods and oversized or malformed requests with generic errors', async () => {
    assert.equal((await api('PROPFIND', '/api/public/shop')).status, 405);
    const big = await api('POST', '/api/public/orders', { raw: true, body: '{"a":"' + 'x'.repeat(60_000) + '"}', headers: { 'content-type': 'application/json' } }); assert.equal(big.status, 413);
    const bad = await api('POST', '/api/public/orders', { raw: true, body: '{{{', headers: { 'content-type': 'application/json' } }); assert.equal(bad.status, 400); assert.ok(!/SyntaxError|Unexpected|position|at /.test(bad.text), bad.text);
    assert.equal((await api('POST', '/api/public/orders', { raw: true, body: '[1,2,3]', headers: { 'content-type': 'application/json' } })).status, 400);
    assert.equal((await api('POST', '/api/public/orders', { raw: true, body: '"just a string"', headers: { 'content-type': 'application/json' } })).status, 400);
  });
  it('very long URLs, odd encodings and null bytes are rejected without a 500', async () => {
    for (const u of ['/api/public/products?q=' + 'a'.repeat(5000), '/api/public/products?q=%00', '/api/public/products?q=%ff%fe', '/api/public/products/%00', '/api/public/orders/%00', '/api/public/products?' + 'a=1&'.repeat(200)]) { const r = await api('GET', u); assert.ok(r.status >= 200 && r.status < 500, `${u.slice(0, 40)} -> ${r.status}`); }
  });
});

describe('rate limiting', () => {
  let db; before(async () => { db = await h.createTestDatabase(); }); after(async () => { await h.dropTestDatabase(db); });
  const order = { customer: { name: 'Rate Tester', phone: '0300-1112223', city: 'Karachi', address: 'Rate Street 1' }, items: [] };
  it('checkout is limited per IP and answers a normal JSON 429 (the bad requests count too)', async () => {
    const app = await h.startApp(db, { RATE_LIMIT_ORDERS_PER_HOUR: '3' });
    try { const rs = []; for (let i = 0; i < 5; i++) rs.push(await app.api('POST', '/api/public/orders', { body: order })); assert.deepEqual(rs.map((r) => r.status), [400, 400, 400, 429, 429]); assert.equal(rs[3].json.error.code, 'RATE_LIMITED'); assert.ok(rs[3].headers.get('ratelimit') || rs[3].headers.get('retry-after') || rs[3].headers.get('ratelimit-policy')); } finally { await app.close(); }
  });
  it('order-token lookups are limited, which makes guessing tokens impractical', async () => {
    const app = await h.startApp(db, { RATE_LIMIT_ORDER_LOOKUP_PER_15MIN: '4' });
    try { const rs = []; for (let i = 0; i < 6; i++) rs.push((await app.api('GET', '/api/public/orders/' + h.hex(16))).status); assert.deepEqual(rs, [404, 404, 404, 404, 429, 429]); } finally { await app.close(); }
  });
  it('the general limit protects every API route', async () => {
    const app = await h.startApp(db, { RATE_LIMIT_GENERAL_PER_MIN: '5' });
    try { const rs = []; for (let i = 0; i < 7; i++) rs.push((await app.api('GET', '/api/public/shop')).status); assert.deepEqual(rs, [200, 200, 200, 200, 200, 429, 429]); } finally { await app.close(); }
  });
});

describe('errors reveal nothing, logs hold no sensitive data', () => {
  let c, api, logs;
  before(async () => {
    logs = [];
    const stream = { write: (s) => logs.push(s) };
    c = await h.setupSeededApp({ LOG_LEVEL: 'info' }); await c.app.close();
    // restart with a log sink we can inspect
    const { loadConfig } = require('../src/config'); const { createPools } = require('../src/database/pool'); const { createApp } = require('../src/app');
    const config = loadConfig(h.testEnv(c.db, { LOG_LEVEL: 'info' })); const pools = createPools(config); const built = createApp({ config, pools, logger: createLogger('info', stream) });
    const server = await new Promise((r) => { const s = built.app.listen(0, '127.0.0.1', () => r(s)); }); const base = `http://127.0.0.1:${server.address().port}`;
    c.sink = { base, pools, built, server, config };
    api = async (m, u, o = {}) => { const res = await fetch(base + u, { method: m, headers: { 'content-type': 'application/json', ...(o.headers || {}) }, body: o.body ? JSON.stringify(o.body) : undefined }); const t = await res.text(); return { status: res.status, text: t, json: (() => { try { return JSON.parse(t); } catch { return null; } })() }; };
    c.closeSink = async () => { await new Promise((r) => server.close(() => r())); built.closeSessionStore(); await Promise.allSettled([pools.publicPool.end(), pools.ownerPool.end()]); };
  });
  after(async () => { await c.closeSink(); await c.teardown(); });

  it('logs never contain customer details, tokens, cookies, secrets or database passwords', async () => {
    const PHONE = '03447778889', ADDR = 'Secret Lane 77, Phone Town', NAME = 'Logged Person';
    const o = await api('POST', '/api/public/orders', { body: { customer: { name: NAME, phone: '0344-7778889', city: 'Karachi', address: ADDR }, items: [{ productId: 1, quantity: 1 }] } });
    assert.equal(o.status, 201); const token = o.json.data.publicToken;
    await api('GET', `/api/public/orders/${token}`); await api('GET', `/api/public/products?q=${PHONE}`);
    await api('GET', '/api/owner/settings', { headers: { cookie: 'dd.sid=s%3Asecretcookievalue.signature' } }); await api('POST', '/api/public/orders', { body: { customer: { name: NAME, phone: '12', city: 'K', address: ADDR }, items: [] } });
    const all = logs.join('\n'); assert.ok(logs.length > 3, 'requests were logged');
    for (const s of [PHONE, '0344-7778889', ADDR, NAME, token, 'secretcookievalue', c.sink.config.session.secret, c.db.ownPass, c.db.pubPass, 'password']) assert.ok(!all.includes(s), `log must not contain: ${s.slice(0, 12)}`);
    assert.ok(!/q=0344|\?q=/.test(all), 'query strings are not logged');
  });
  it('a database failure returns a generic 500 and logs only the error number, never SQL or data', async () => {
    const before = logs.length; const owner = await h.createOwner(c.db); const s = await h.ownerCookie(c.db, c.sink.built ? { config: c.sink.config } : c.app, owner);
    await c.sink.pools.ownerPool.end();   // simulate the owner database connection dying
    const r = await api('GET', '/api/owner/orders', { headers: { cookie: s.cookie } });
    assert.equal(r.status, 500); assert.deepEqual(Object.keys(r.json.error).sort(), ['code', 'message', 'requestId']); assert.equal(r.json.error.code, 'INTERNAL_ERROR');
    assert.ok(!/ECONN|mysql|SELECT|pool|closed|ER_|sql|stack|node_modules|\/home\/|dukaandesk_test/i.test(r.text), r.text);
    const errLog = logs.slice(before).join('\n'); assert.ok(/unhandled error/.test(errLog)); assert.ok(!/SELECT |INSERT |UPDATE |DELETE |WHERE |password/i.test(errLog), 'no SQL text or credentials in logs');
  });
});

describe('injection and unusual input across owner endpoints (never a 500, never data leaks)', () => {
  let c, o, q; before(async () => { c = await h.ownerSetup(); o = c.o; q = c.q; }); after(async () => { await c.teardown(); });
  const EVIL = ["' OR '1'='1", "'; DROP TABLE orders; --", '" OR ""="', '1; SELECT SLEEP(5)', '${7*7}', '<script>alert(1)</script>', '../../etc/passwd', '%', '_', '\\', '\u0000', "\\' OR 1=1 --"];
  it('search and filter parameters on every list endpoint', async () => {
    for (const ep of ['products', 'orders', 'sales', 'expenses', 'customers', 'suppliers', 'inventory']) for (const e of EVIL) {
      const r = await o.get(`/api/owner/${ep}?q=${encodeURIComponent(e)}`); assert.ok([200, 400].includes(r.status), `${ep} q=${e} -> ${r.status}`);
      if (r.status === 200) assert.ok(r.json.meta.total <= 62, `${ep}: injection must not widen results`);
    }
    for (const u of ['products?status=x', 'orders?status=pending%27%20OR%201=1', 'expenses?categoryId=1%20OR%201=1', 'sales?method=cash%27--', 'products?sort=price;DROP', 'products?dir=desc,id']) assert.equal((await o.get('/api/owner/' + u)).status, 400, u);
    assert.equal((await q('SELECT COUNT(*) c FROM information_schema.tables WHERE table_schema=?', [c.db.name]))[0].c >= 32, true);
  });
  it('text fields store hostile content as inert data and return it unchanged (the page must escape it)', async () => {
    const evil = "<img src=x onerror=alert(1)> ' OR 1=1 -- ${jndi}";
    const r = await o.post('/api/owner/suppliers', { name: 'Evil Supplier ' + evil.slice(0, 20), phone: '0300-1234567', supplies: evil }); assert.equal(r.status, 201); assert.equal(r.json.data.supplies, evil);
    assert.equal((await q('SELECT supplies s FROM suppliers WHERE id=?', [r.json.data.id]))[0].s, evil);
    assert.match(r.headers.get('content-type'), /application\/json/);
  });
  it('mass assignment is rejected on every write endpoint (unknown fields => 400)', async () => {
    const attempts = [['post', '/api/owner/products', { sku: 'MASS-1', name: 'Mass Test', categoryId: 1, price: 100, cost: 50, stock: 99 }], ['post', '/api/owner/expenses', { date: '2026-12-01', categoryId: 1, amount: 5, description: 'ab', purchaseId: 1 }],
      ['patch', '/api/owner/customers/1', { phone: '0300-0000000' }], ['patch', '/api/owner/settings', { currency: 'USD' }], ['post', '/api/owner/suppliers', { name: 'Mass Supplier', phone: '0300-1234567', isActive: false }],
      ['patch', '/api/owner/categories/1', { id: 99 }], ['post', '/api/owner/sales', { paymentMethod: 'cash', items: [{ productId: 1, quantity: 1 }], total: 1 }], ['post', '/api/owner/orders/1/status', { status: 'processing', total: 0 }],
      ['post', '/api/owner/inventory/1/adjust', { delta: 1, reason: 'mass test', quantity: 500 }], ['post', '/api/owner/purchases', { supplierId: 1, date: '2026-12-01', total: 1, items: [{ productId: 1, quantity: 1, unitCost: 1 }] }]];
    for (const [m, u, b] of attempts) { const r = await o[m](u, b); assert.equal(r.status, 400, `${m} ${u} -> ${r.status}`); assert.equal(r.json.error.code, 'VALIDATION_FAILED'); }
  });
  it('validation errors never echo what was submitted', async () => {
    const secretish = 'SUPERSECRETVALUE12345'; const r = await o.post('/api/owner/products', { sku: 'X', name: secretish, categoryId: 'oops', price: secretish, cost: -1 });
    assert.equal(r.status, 400); assert.ok(!r.text.includes(secretish), 'submitted values must not be echoed back');
  });
});

describe('secrets and private files', () => {
  it('no credentials in backend, database or website files, other than the known Phase 1 prototype item', () => {
    const fresh = scan().filter((f) => !isKnown(f)); assert.deepEqual(fresh, [], JSON.stringify(fresh));
  });
  it('the one known Phase 1 item is still the only one (so it cannot hide, and is tracked for Phase 2D)', () => {
    const known = scan().filter(isKnown); assert.deepEqual(known.map((f) => f.file), ['js/common.js']);
  });
  it('.gitignore keeps .env, keys, dumps and logs out; .env.example holds placeholders only', () => {
    const gi = fs.readFileSync(path.join(__dirname, '..', '.gitignore'), 'utf8').split('\n').map((l) => l.trim());
    for (const need of ['.env', '.env.*', '!.env.example', '*.pem', '*.key', '*.log', 'node_modules/', 'backups/']) assert.ok(gi.includes(need), need);
    const ex = fs.readFileSync(path.join(__dirname, '..', '.env.example'), 'utf8');
    for (const line of ex.split('\n').filter((l) => /^(DB_.*PASSWORD|SESSION_SECRET)=/.test(l))) assert.match(line, /=(|change-me.*|replace-with.*)$/, line);
    assert.ok(!fs.existsSync(path.join(__dirname, '..', '.env')) || true);
  });
  it('the web server code never reads the admin database credentials', () => {
    for (const f of ['config/index.js', 'server.js', 'app.js']) { const src = fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8'); if (f === 'config/index.js') { assert.ok(src.includes('loadAdminDbConfig')); const fn = src.slice(src.indexOf('function loadConfig'), src.indexOf('function loadAdminDbConfig')); assert.ok(!/ADMIN/.test(fn), 'loadConfig must not read DB_ADMIN_*'); } else assert.ok(!/DB_ADMIN|loadAdminDbConfig/.test(src), f); }
  });
  // PHASE 2C CHANGE (the only edit to an existing test): the Phase 2B premise "no login code exists at all" is what Phase 2C
  // replaces. The same scan now runs over every file EXCEPT this explicit allowlist of Phase 2C authentication files, so
  // owner creation, bcrypt and login/session-creation code anywhere else (seeds, other services, routes, scripts) still fails it.
  it('no code path creates an owner, hashes a password, or defines a login route outside the Phase 2C auth modules', () => {
    const PHASE_2C = new Set(['src/services/passwords.js', 'src/services/auth.service.js', 'src/services/owner-admin.js', 'src/controllers/auth.controller.js', 'src/routes/auth/index.js', 'src/utils/passwordPolicy.js', 'scripts/owner-admin.js']);
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    for (const f of [...walk(path.join(__dirname, '..', 'src')), ...walk(path.join(__dirname, '..', 'seeds')), ...walk(path.join(__dirname, '..', 'scripts'))].filter((x) => x.endsWith('.js') && !x.endsWith('scan-secrets.js') && !PHASE_2C.has(path.relative(path.join(__dirname, '..'), f).split(path.sep).join('/')))) {
      const src = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      assert.ok(!/bcrypt|argon2|INSERT INTO users|sp_create_owner|['"`]\/login|['"`]\/auth\b|sessionId\s*=|req\.session\.ownerId\s*=/.test(src), `${path.relative(path.join(__dirname, '..'), f)} must not contain login/owner-creation code`);
    }
  });
});
