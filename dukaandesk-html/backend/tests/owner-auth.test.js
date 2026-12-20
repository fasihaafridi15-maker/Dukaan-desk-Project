'use strict';
// Phase 2B tests of the owner GUARD. There is no login route yet (Phase 2C), so these tests write the same session
// record a future login will write, sign the cookie exactly as express-session does, and exercise the real guard.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const cookieSignature = require('cookie-signature');
const h = require('./helpers');

const fill = (p) => p.replace(/:[A-Za-z]+/g, '1');
const SETTINGS = '/api/owner/settings';

describe('owner API is closed by default', () => {
  let ctx, api, db, ownerId;
  before(async () => { ctx = await h.setupSeededApp(); api = ctx.app.api; db = ctx.db; ownerId = await h.createOwner(db); });
  after(async () => { await ctx.teardown(); });
  const q = async (sql, p) => (await db.admin.query(sql, p))[0];
  const session = (opts) => h.ownerCookie(db, ctx.app, ownerId, opts);

  it('the route registry lists exactly the intended public routes (anything new must be reviewed)', () => {
    const pub = ctx.app.registry.filter((r) => r.access === 'public').map((r) => `${r.method} ${r.path}`).sort();
    assert.deepEqual(pub, ['GET /api/health', 'GET /api/public/categories', 'GET /api/public/orders/:token', 'GET /api/public/products', 'GET /api/public/products/:id', 'GET /api/public/shop', 'POST /api/public/orders']);
  });

  it('EVERY owner route answers 401 without a session (no route can be forgotten)', async () => {
    const owner = ctx.app.registry.filter((r) => r.access === 'owner');
    assert.ok(owner.length >= 55, `expected many owner routes, found ${owner.length}`);
    for (const r of owner) {
      const res = await api(r.method, fill(r.path), { body: ['GET', 'DELETE'].includes(r.method) ? undefined : {} });
      assert.equal(res.status, 401, `${r.method} ${r.path}`);
      assert.equal(res.json.error.code, 'UNAUTHENTICATED');
      assert.equal(res.headers.get('set-cookie'), null, `${r.method} ${r.path} must not issue a cookie`);
    }
  });

  it('unauthenticated requests learn nothing: unknown owner paths and invalid input also answer 401', async () => {
    for (const [m, u] of [['GET', '/api/owner/does-not-exist'], ['GET', '/api/owner'], ['POST', '/api/owner/products/abc/archive'], ['GET', '/api/owner/orders?status=hacked'], ['DELETE', '/api/owner/orders/1'], ['GET', '/api/owner/%252e%252e/public/shop'], ['GET', '/api/owner//settings']]) {
      const r = await api(m, u); assert.equal(r.status, 401, `${m} ${u} -> ${r.status}`);
    }
  });

  it('no owner data is reachable through a public path or a different method', async () => {
    for (const u of ['/api/public/customers', '/api/public/orders', '/api/public/inventory', '/api/public/reports/summary', '/api/public/suppliers', '/api/public/expenses', '/api/public/audit-logs', '/api/public/settings', '/api/customers', '/api/orders', '/api/admin']) assert.equal((await api('GET', u)).status, 404, u);
    for (const m of ['PATCH', 'DELETE', 'PUT']) assert.equal((await api(m, '/api/public/products/1', { body: {} })).status, 404, m);
  });

  it('a real owner session opens the door (GET needs no CSRF token)', async () => {
    const s = await session(); const r = await api('GET', SETTINGS, { cookie: s.cookie });
    assert.equal(r.status, 200); assert.equal(r.json.data.shopName, 'Al-Noor Collection');
  });

  describe('forged, expired and tampered sessions', () => {
    const rejected = async (cookie, label) => { const r = await api('GET', SETTINGS, { cookie }); assert.equal(r.status, 401, label); };
    it('garbage, unsigned and wrongly signed cookies', async () => {
      const s = await session(); const name = ctx.app.config.session.cookieName;
      await rejected(`${name}=garbage`, 'garbage'); await rejected(`${name}=${s.sid}`, 'unsigned sid'); await rejected(`${name}=s%3A${s.sid}`, 's: without signature');
      await rejected(`${name}=${encodeURIComponent('s:' + cookieSignature.sign(s.sid, 'a-different-secret-entirely-0123456789'))}`, 'wrong secret');
      await rejected(`${name}=${encodeURIComponent('s:' + cookieSignature.sign(h.hex(32), ctx.app.config.session.secret))}`, 'valid signature, unknown session');
      const good = decodeURIComponent(s.cookie.split('=')[1]); await rejected(`${name}=${encodeURIComponent(good.slice(0, -2) + 'xx')}`, 'tampered signature');
      assert.equal((await api('GET', SETTINGS, { cookie: s.cookie })).status, 200, 'the genuine cookie still works');
    });
    it('session data that does not describe a logged-in owner', async () => {
      const cases = { 'no ownerId': { ownerId: undefined }, 'string id': { ownerId: '1' }, 'zero': { ownerId: 0 }, 'negative': { ownerId: -1 }, 'float': { ownerId: 1.5 }, 'unknown user': { ownerId: 987654 }, 'boolean': { ownerId: true } };
      for (const [label, extra] of Object.entries(cases)) { const s = await h.ownerCookie(db, ctx.app, extra.ownerId === undefined ? undefined : ownerId, { extra: { ownerId: extra.ownerId } }); await rejected(s.cookie, label); }
      const s2 = await session({ authenticatedAt: NaN }); await rejected(s2.cookie, 'no authentication time');
    });
    it('an expired session row is refused', async () => { const s = await session({ expiresInSec: -60 }); await rejected(s.cookie, 'expired'); });
    it('a session older than the 12-hour absolute limit is refused AND destroyed', async () => {
      const s = await session({ authenticatedAt: Date.now() - 13 * 3600_000 }); await rejected(s.cookie, 'too old');
      assert.equal((await q('SELECT COUNT(*) c FROM sessions WHERE session_id=?', [s.sid]))[0].c, 0);
    });
    it('a deactivated owner loses access immediately and the session is destroyed', async () => {
      const id2 = await h.createOwner(db, 'second@test.pk').catch(() => null);   // second ACTIVE owner is refused by the database
      assert.equal(id2, null, 'the database allows only one active owner');
      const s = await session(); assert.equal((await api('GET', SETTINGS, { cookie: s.cookie })).status, 200);
      await q('UPDATE users SET is_active = 0 WHERE id = ?', [ownerId]);
      await rejected(s.cookie, 'deactivated'); assert.equal((await q('SELECT COUNT(*) c FROM sessions WHERE session_id=?', [s.sid]))[0].c, 0);
      await q('UPDATE users SET is_active = 1 WHERE id = ?', [ownerId]);
      const s2 = await session(); assert.equal((await api('GET', SETTINGS, { cookie: s2.cookie })).status, 200, 'works again once reactivated');
    });
  });

  describe('CSRF and cross-site protection for state-changing requests', () => {
    it('needs the per-session token header; GET does not', async () => {
      const s = await session(); const body = { openingHours: '9:00 am to 10:00 pm' };
      let r = await api('PATCH', SETTINGS, { cookie: s.cookie, body }); assert.equal(r.status, 403); assert.equal(r.json.error.code, 'FORBIDDEN');
      r = await api('PATCH', SETTINGS, { cookie: s.cookie, body, headers: { 'x-csrf-token': 'wrong-token-value-wrong-token-value-1234' } }); assert.equal(r.status, 403);
      r = await api('PATCH', SETTINGS, { cookie: s.cookie, body, headers: { 'x-csrf-token': s.csrf.slice(0, -1) } }); assert.equal(r.status, 403);
      r = await api('PATCH', SETTINGS, { cookie: s.cookie, body, headers: { 'x-csrf-token': s.csrf } }); assert.equal(r.status, 200); assert.equal(r.json.data.openingHours, body.openingHours);
      assert.equal((await api('GET', SETTINGS, { cookie: s.cookie })).status, 200);
    });
    it('refuses every write when the session has no usable CSRF token (fails closed)', async () => {
      const s = await session({ csrf: 'short' }); const r = await api('PATCH', SETTINGS, { cookie: s.cookie, body: { city: 'Hyderabad, Sindh' }, headers: { 'x-csrf-token': 'short' } }); assert.equal(r.status, 403);
    });
    it('refuses requests that come from another website, even with a valid token', async () => {
      const s = await session(); const body = { city: 'Hyderabad, Sindh' };
      let r = await api('PATCH', SETTINGS, { cookie: s.cookie, body, headers: { 'x-csrf-token': s.csrf, origin: 'https://evil.example' } }); assert.equal(r.status, 403);
      r = await api('PATCH', SETTINGS, { cookie: s.cookie, body, headers: { 'x-csrf-token': s.csrf, origin: 'http://localhost:5173' } }); assert.equal(r.status, 200, 'allow-listed origin works');
      r = await api('PATCH', SETTINGS, { cookie: s.cookie, body, headers: { 'x-csrf-token': s.csrf, origin: ctx.app.base } }); assert.equal(r.status, 200, 'same origin works');
    });
    it('writes must be JSON, which also blocks plain HTML form posts', async () => {
      const s = await session(); const r = await api('PATCH', SETTINGS, { cookie: s.cookie, raw: true, body: 'city=x', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-csrf-token': s.csrf } }); assert.equal(r.status, 415);
    });
  });

  describe('session cookie flags (production session configuration, exercised by creating a session in a throwaway app)', () => {
    // Phase 2C will create sessions at login. Here a tiny test-only route creates one through the REAL createSession middleware.
    const express = require('express');
    const { createSession } = require('../src/middleware/auth');
    const { loadConfig } = require('../src/config');
    const { createPools } = require('../src/database/pool');
    async function cookieFor(env, headers = {}) {
      const config = loadConfig(h.testEnv(db, env)); const pools = createPools(config);
      const app = express(); if (config.trustProxy > 0) app.set('trust proxy', config.trustProxy);
      const { middleware, store } = createSession({ config, ownerPool: pools.ownerPool });
      app.use(middleware); app.get('/t', (req, res) => { req.session.ownerId = 1; res.json({ ok: true }); });
      const srv = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
      try { const r = await fetch(`http://127.0.0.1:${srv.address().port}/t`, { headers }); return { c: r.headers.get('set-cookie'), config }; }
      finally { await new Promise((r) => srv.close(r)); store.close(); await pools.close(); }
    }
    it('default: HttpOnly, SameSite=Strict, Path=/, signed id, finite lifetime; not Secure over plain http (development)', async () => {
      const { c } = await cookieFor({});
      assert.ok(/^dd\.sid=s%3A[0-9a-f]{64}\./.test(c), 'signed cookie: ' + c); assert.ok(/HttpOnly/i.test(c) && /SameSite=Strict/i.test(c) && /Path=\//i.test(c) && /Expires=/i.test(c), c);
      assert.ok(!/;\s*Secure/i.test(c));
    });
    it('production-style: Secure + HttpOnly + SameSite=Lax when configured behind an HTTPS proxy', async () => {
      const { c } = await cookieFor({ COOKIE_SECURE: 'true', TRUST_PROXY: '1', COOKIE_SAMESITE: 'lax' }, { 'x-forwarded-proto': 'https' });
      assert.ok(/;\s*Secure/i.test(c) && /HttpOnly/i.test(c) && /SameSite=Lax/i.test(c), c);
    });
    it('a Secure cookie is never sent over plain http (the session simply is not created)', async () => {
      const { c } = await cookieFor({ COOKIE_SECURE: 'true' }); assert.equal(c, null);
    });
    it('the session record in MySQL stores the id (not a password or hash) and expires', async () => {
      const [rows] = await db.admin.query('SELECT session_id, expires, data FROM sessions WHERE data LIKE \'%"ownerId":1%\' LIMIT 1');
      for (const r of rows) { assert.match(r.session_id, /^[0-9a-f]{64}$/); assert.ok(r.expires > 0); assert.ok(!/password|hash/i.test(r.data)); }
    });
  });

  describe('rate limiting on the owner area applies before the guard', () => {
    it('answers 429 after the limit, as a normal JSON error', async () => {
      const small = await h.startApp(db, { RATE_LIMIT_OWNER_PER_MIN: '5' });
      try { let last; for (let i = 0; i < 7; i++) last = await small.api('GET', SETTINGS); assert.equal(last.status, 429); assert.equal(last.json.error.code, 'RATE_LIMITED'); assert.ok(last.headers.get('ratelimit') || last.headers.get('ratelimit-policy') || last.headers.get('retry-after')); } finally { await small.close(); }
    });
  });
});
