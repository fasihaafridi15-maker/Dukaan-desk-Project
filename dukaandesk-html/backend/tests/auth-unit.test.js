'use strict';
// Phase 2C unit tests. These need NO database and NO npm packages: the logic is exercised through small hand-written
// fakes at the boundaries (database pool, bcrypt library, session object). The integration tests that use the real
// stack (MySQL, bcrypt, express, HTTP) are in auth-*.test.js.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { validatePassword } = require('../src/utils/passwordPolicy');
const { createPasswordService } = require('../src/services/passwords');
const { csrfProtection, newCsrfToken, safeEqual } = require('../src/middleware/csrf');
const { requireJsonBody } = require('../src/middleware/contentType');
const { requireOwner } = require('../src/middleware/guard');
const { authService } = require('../src/services/auth.service');
const { authController } = require('../src/controllers/auth.controller');
const { ownerAdmin, OwnerAdminError } = require('../src/services/owner-admin');
const { AppError } = require('../src/utils/errors');

const ROOT = path.resolve(__dirname, '..');
const GOOD = 'Tr1cky-Horse-Battery-77';

// ---- fakes -----------------------------------------------------------------------------------------------------
const fakeBcrypt = () => { const calls = []; return { calls,
  hash: async (p, cost) => { calls.push(['hash', cost]); return `$2b$${cost}$FAKE.${Buffer.from(p).toString('base64')}`; },
  compare: async (p, h) => { calls.push(['compare', h]); return h === `$2b$10$FAKE.${Buffer.from(p).toString('base64')}`; } }; };
const run = (mw, req) => new Promise((resolve) => { const r = mw(req, {}, (e) => resolve(e || null)); if (r && r.catch) r.catch((e) => resolve(e)); });
const hdr = (h) => (n) => h[n.toLowerCase()];

describe('password policy (server-side)', () => {
  it('accepts a long mixed password', () => assert.equal(validatePassword(GOOD).ok, true));
  it('rejects short, empty, non-string', () => { for (const p of ['', 'Ab1!', 'Short1!shor', undefined, null, 12345678901234]) assert.equal(validatePassword(p).ok, false, String(p)); });
  it('rejects letters-only and digits-only', () => { assert.equal(validatePassword('abcdefghijklmnop').ok, false); assert.equal(validatePassword('4829174650381726').ok, false); });
  it('rejects common/guessable and repetitive passwords', () => { for (const p of ['Password-12345678', 'qwerty-qwerty-99', 'aaaaaaaaaaaa1', 'MyDukaanDesk#2026x']) assert.equal(validatePassword(p).ok, false, p); });
  it('rejects passwords over 72 bytes (bcrypt limit), counting bytes not characters', () => {
    const base = 'aB3$xY' + 'qwzk'.repeat(16) + '1Z';   // 72 bytes
    assert.equal(Buffer.byteLength(base), 72); assert.equal(validatePassword(base).ok, true); assert.equal(validatePassword(base + 'k').ok, false);
    assert.equal(validatePassword('é1' + 'é'.repeat(36)).ok, false, '2-byte characters exceed 72 bytes sooner');
  });
  it('rejects control characters', () => assert.equal(validatePassword('Good-pass-word1\u0000').ok, false));
  it('rejects passwords containing the email name or display name', () => {
    assert.equal(validatePassword('imran.qureshi-2026!', { email: 'imran.qureshi@shop.pk' }).ok, false);
    assert.equal(validatePassword('Xx-Qureshi-914-zz', { displayName: 'Imran Qureshi' }).ok, false);
  });
  it('never repeats the password in its messages', () => { const r = validatePassword('Password-12345678'); assert.ok(!JSON.stringify(r).includes('Password-12345678')); });
});

describe('password service (bcrypt wrapper)', () => {
  it('hashes with the configured cost and verifies through the library', async () => {
    const lib = fakeBcrypt(); const p = createPasswordService({ cost: 10, lib });
    const h = await p.hash(GOOD); assert.match(h, /^\$2b\$10\$/); assert.ok(!h.includes(GOOD));
    assert.equal(await p.verify(GOOD, h), true); assert.equal(await p.verify('wrong-password-1', h), false);
  });
  it('a library error counts as "no match", never a crash or a pass', async () => {
    const p = createPasswordService({ cost: 10, lib: { hash: async () => 'x', compare: async () => { throw new Error('boom'); } } });
    assert.equal(await p.verify('a', 'b'), false);
  });
  it('refuses passwords longer than 72 bytes even if the library (which truncates) says they match', async () => {
    const p = createPasswordService({ cost: 10, lib: { hash: async () => 'x', compare: async () => true } });
    assert.equal(await p.verify('x'.repeat(73), 'h'), false); assert.equal(await p.verify('x'.repeat(72), 'h'), true);
  });
  it('the dummy hash is computed once, from random data, at the configured cost', async () => {
    const lib = fakeBcrypt(); const p = createPasswordService({ cost: 12, lib });
    const [a, b] = await Promise.all([p.dummyHash(), p.dummyHash()]); assert.equal(a, b); assert.equal(lib.calls.filter((c) => c[0] === 'hash').length, 1); assert.match(a, /^\$2b\$12\$/);
  });
});

describe('CSRF middleware', () => {
  const CFG = { config: { corsOrigins: ['https://shop.example.pk'] } };
  const T = newCsrfToken();
  const mk = (over = {}) => ({ method: 'POST', protocol: 'https', session: { csrfToken: T }, get: hdr({ host: 'api.example.pk', 'x-csrf-token': T, ...(over.headers || {}) }), ...over });
  it('tokens are 64 hex chars (256 bits) and unique', () => { assert.match(T, /^[0-9a-f]{64}$/); assert.notEqual(T, newCsrfToken()); });
  it('safe methods pass without a token', async () => { for (const m of ['GET', 'HEAD', 'OPTIONS']) assert.equal(await run(csrfProtection(CFG), mk({ method: m, headers: { 'x-csrf-token': undefined } })), null); });
  it('accepts the right token', async () => assert.equal(await run(csrfProtection(CFG), mk()), null));
  it('rejects missing, wrong, truncated and padded tokens (403)', async () => {
    for (const t of [undefined, 'x'.repeat(64), T.slice(0, -1), T + '0', '']) { const e = await run(csrfProtection(CFG), mk({ headers: { 'x-csrf-token': t } })); assert.equal(e && e.status, 403, String(t)); }
  });
  it('fails closed when the session has no usable token', async () => {
    for (const s of [undefined, {}, { csrfToken: 'short' }, { csrfToken: 12345 }]) { const e = await run(csrfProtection(CFG), mk({ session: s, headers: { 'x-csrf-token': 'short' } })); assert.equal(e && e.status, 403); }
  });
  it('checks Origin: allow-list and same origin pass, everything else is refused', async () => {
    assert.equal(await run(csrfProtection(CFG), mk({ headers: { origin: 'https://shop.example.pk' } })), null);
    assert.equal(await run(csrfProtection(CFG), mk({ headers: { origin: 'https://api.example.pk' } })), null);
    for (const o of ['https://evil.example', 'null', 'http://shop.example.pk', 'https://shop.example.pk.evil.example']) assert.equal((await run(csrfProtection(CFG), mk({ headers: { origin: o } }))).status, 403, o);
  });
  it('without an Origin header, a cross-site Sec-Fetch-Site is refused; same-origin and non-browser clients pass', async () => {
    for (const s of ['cross-site', 'same-site']) assert.equal((await run(csrfProtection(CFG), mk({ headers: { 'sec-fetch-site': s } }))).status, 403, s);
    for (const s of ['same-origin', 'none', undefined]) assert.equal(await run(csrfProtection(CFG), mk({ headers: { 'sec-fetch-site': s } })), null, String(s));
  });
  it('safeEqual is length-safe', () => { assert.equal(safeEqual('abc', 'abcd'), false); assert.equal(safeEqual('abc', 'abc'), true); });
});

describe('JSON-only bodies', () => {
  const mk = (method, headers) => ({ method, headers, is: (t) => (headers['content-type'] || '').startsWith(t) });
  it('refuses a non-JSON body on POST/PUT/PATCH (415)', async () => {
    for (const m of ['POST', 'PUT', 'PATCH']) for (const ct of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', undefined])
      assert.equal((await run(requireJsonBody, mk(m, { 'content-length': '5', 'content-type': ct }))).status, 415, `${m} ${ct}`);
  });
  it('allows JSON, empty bodies and safe methods', async () => {
    assert.equal(await run(requireJsonBody, mk('POST', { 'content-length': '5', 'content-type': 'application/json' })), null);
    assert.equal(await run(requireJsonBody, mk('POST', {})), null); assert.equal(await run(requireJsonBody, mk('POST', { 'content-length': '0' })), null);
    assert.equal(await run(requireJsonBody, mk('GET', { 'content-length': '5', 'content-type': 'text/plain' })), null);
  });
});

describe('owner guard', () => {
  const NOW = Date.now();
  const pool = (user) => ({ calls: 0, async execute() { this.calls++; return [user ? [user] : []]; } });
  const USER = { id: 7, email: 'o@shop.pk', display_name: 'Shop Owner', role: 'owner', is_active: 1, password_changed_at: '2026-12-01 10:00:00' };
  const sess = (data) => { const s = { ...data, destroyed: false, destroy(cb) { s.destroyed = true; cb(); } }; return s; };
  const go = async (user, data) => { const req = { session: sess(data) }; const err = await run(requireOwner({ ownerPool: pool(user) }), req); return { err, req }; };
  const OK = { ownerId: 7, authenticatedAt: NOW, csrfToken: 'x'.repeat(40), pwdChangedAt: '2026-12-01 10:00:00' };
  it('lets a valid owner session through and exposes only id, email and display name', async () => { const { err, req } = await go(USER, OK); assert.equal(err, null); assert.deepEqual({ ...req.owner }, { id: 7, email: 'o@shop.pk', displayName: 'Shop Owner' }); assert.ok(Object.isFrozen(req.owner)); });
  it('401 for no session, no owner id, bad owner ids and no authentication time (without touching the database)', async () => {
    for (const d of [undefined, {}, { ...OK, ownerId: '7' }, { ...OK, ownerId: 0 }, { ...OK, ownerId: -1 }, { ...OK, ownerId: 1.5 }, { ...OK, ownerId: true }, { ...OK, authenticatedAt: NaN }, { ...OK, authenticatedAt: undefined }]) {
      const req = { session: d ? sess(d) : undefined }; const p = pool(USER); const err = await run(requireOwner({ ownerPool: p }), req); assert.equal(err && err.status, 401); assert.equal(p.calls, 0);
    }
  });
  it('401 and destroys a session older than the 12 hour absolute limit', async () => { const { err, req } = await go(USER, { ...OK, authenticatedAt: NOW - 13 * 3600_000 }); assert.equal(err.status, 401); assert.equal(req.session.destroyed, true); });
  it('401 and destroys the session for an unknown, deactivated or non-owner user', async () => {
    for (const u of [null, { ...USER, is_active: 0 }, { ...USER, role: 'staff' }]) { const { err, req } = await go(u, OK); assert.equal(err.status, 401); assert.equal(req.session.destroyed, true); }
  });
  it('401 and destroys a session created before the last password change', async () => { const { err, req } = await go({ ...USER, password_changed_at: '2026-12-14 09:00:00' }, OK); assert.equal(err.status, 401); assert.equal(req.session.destroyed, true); });
  it('keeps accepting sessions written by the Phase 2B test helper (no pwdChangedAt field)', async () => { const { pwdChangedAt, ...legacy } = OK; assert.equal((await go(USER, legacy)).err, null); });
});

describe('auth service (login, lockout, password change) with a scripted database', () => {
  const CONFIG = { auth: { hashCost: 10, maxAttempts: 5, lockMinutes: 15 } };
  function setup(user, { purgeFails = false } = {}) {
    const lib = fakeBcrypt(); const log = [];
    const pool = { async execute(sql, params) {
      log.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
      if (/FROM users WHERE email/.test(sql) || /FROM users WHERE id/.test(sql)) return [user ? [user] : []];
      if (/DELETE FROM sessions/.test(sql) && purgeFails) throw new Error('db down');
      return [[]];
    } };
    const passwords = createPasswordService({ cost: 10, lib });
    const svc = authService({ config: CONFIG, logger: { error() {} }, ownerPool: pool, passwords });
    return { svc, lib, log, compares: () => lib.calls.filter((c) => c[0] === 'compare') };
  }
  const hashOf = (p) => `$2b$10$FAKE.${Buffer.from(p).toString('base64')}`;
  const U = { id: 3, email: 'o@shop.pk', password_hash: hashOf(GOOD), display_name: 'Shop Owner', role: 'owner', is_active: 1, is_locked: 0, password_changed_at: '2026-12-01 10:00:00' };
  const procs = (log) => log.filter((l) => /CALL sp_/.test(l.sql)).map((l) => [l.sql.match(/sp_\w+/)[0], l.params]);

  it('correct password: sp_login_succeeded, returns the owner (no hash)', async () => {
    const { svc, log } = setup(U); const r = await svc.authenticate('o@shop.pk', GOOD);
    assert.equal(r.ok, true); assert.deepEqual(procs(log), [['sp_login_succeeded', [3]]]); assert.ok(!JSON.stringify(r).includes('FAKE'));
  });
  it('wrong password: sp_login_failed(id, 5, 15), reason bad_password', async () => {
    const { svc, log } = setup(U); const r = await svc.authenticate('o@shop.pk', 'not-the-password-1');
    assert.deepEqual([r.ok, r.reason, r.userId], [false, 'bad_password', 3]); assert.deepEqual(procs(log), [['sp_login_failed', [3, 5, 15]]]);
  });
  it('unknown email: still exactly one bcrypt comparison (against the dummy hash), no lockout call', async () => {
    const { svc, log, compares } = setup(null); const r = await svc.authenticate('nobody@shop.pk', GOOD);
    assert.deepEqual([r.ok, r.reason, r.userId], [false, 'unknown_account', null]); assert.equal(compares().length, 1); assert.deepEqual(procs(log), []);
  });
  it('every failure path performs exactly one comparison (equal work => no timing oracle from bcrypt)', async () => {
    for (const u of [null, U, { ...U, is_locked: 1 }, { ...U, is_active: 0 }]) { const { svc, compares } = setup(u); await svc.authenticate('o@shop.pk', 'whatever-123456'); assert.equal(compares().length, 1); }
  });
  it('locked account: the CORRECT password is refused, compared against the dummy hash, and the lock is not extended', async () => {
    const { svc, log, compares } = setup({ ...U, is_locked: 1 }); const r = await svc.authenticate('o@shop.pk', GOOD);
    assert.deepEqual([r.ok, r.reason], [false, 'locked']); assert.notEqual(compares()[0][1], U.password_hash); assert.deepEqual(procs(log), []);
  });
  it('deactivated account: correct password refused, no lockout counting', async () => {
    const { svc, log } = setup({ ...U, is_active: 0 }); const r = await svc.authenticate('o@shop.pk', GOOD); assert.deepEqual([r.ok, r.reason], [false, 'inactive']); assert.deepEqual(procs(log), []);
  });
  it('a password over 72 bytes can never log in', async () => { const { svc } = setup({ ...U, password_hash: hashOf('x'.repeat(80)) }); assert.equal((await svc.authenticate('o@shop.pk', 'x'.repeat(80))).ok, false); });
  it('all SQL uses bound parameters (the email never appears inside SQL text)', async () => { const { svc, log } = setup(null); await svc.authenticate("x'; DROP TABLE users;--@a.pk", GOOD); for (const l of log) assert.ok(!l.sql.includes('DROP'), l.sql); });

  const change = (svc, c, n) => svc.changePassword({ userId: 3, currentPassword: c, newPassword: n });
  it('password change: wrong current password counts as a failed login and changes nothing', async () => {
    const { svc, log } = setup(U); const r = await change(svc, 'wrong-current-1', 'Another-Good-Pass-91'); assert.equal(r.code, 'BAD_CURRENT');
    assert.deepEqual(procs(log), [['sp_login_failed', [3, 5, 15]]]); assert.ok(!log.some((l) => /UPDATE users/.test(l.sql)));
  });
  it('password change: locked account is refused before the password is even checked', async () => { const { svc, compares } = setup({ ...U, is_locked: 1 }); assert.equal((await change(svc, GOOD, 'Another-Good-Pass-91')).code, 'LOCKED'); assert.equal(compares().length, 0); });
  it('password change: weak or unchanged new password is refused and not hashed', async () => {
    const { svc, lib } = setup(U); const w = await change(svc, GOOD, 'short'); assert.equal(w.code, 'WEAK'); assert.ok(w.issues.length > 0);
    assert.equal((await change(svc, GOOD, GOOD)).code, 'SAME'); assert.equal(lib.calls.filter((c) => c[0] === 'hash').length, 0);
  });
  it('password change: stores only a bcrypt hash, stamps password_changed_at and purges the owner sessions', async () => {
    const { svc, log } = setup(U); const r = await change(svc, GOOD, 'Another-Good-Pass-91'); assert.equal(r.ok, true);
    const upd = log.find((l) => /UPDATE users SET password_hash/.test(l.sql)); assert.match(upd.params[0], /^\$2b\$10\$/); assert.ok(!upd.params.includes('Another-Good-Pass-91')); assert.match(upd.sql, /password_changed_at = UTC_TIMESTAMP\(\)/);
    const del = log.find((l) => /DELETE FROM sessions/.test(l.sql)); assert.deepEqual(del.params, ['3']);
  });
  it('password change: a failed session purge is logged but the change stands (the guard rejects old sessions anyway)', async () => { const { svc } = setup(U, { purgeFails: true }); assert.equal((await change(svc, GOOD, 'Another-Good-Pass-91')).ok, true); });
});

describe('auth controller (session handling, generic errors, audit)', () => {
  const CONFIG = { session: { secure: false, sameSite: 'strict', cookieName: 'dd.sid' }, auth: { rotateMs: 30 * 60_000 } };
  function setup({ authResult, changeResult, session = {}, secureReq = true, config = CONFIG } = {}) {
    const order = []; const audits = []; const cleared = [];
    const sess = { ...session,
      regenerate(cb) { order.push('regenerate'); for (const k of Object.keys(sess)) if (typeof sess[k] !== 'function') delete sess[k]; cb(); },
      save(cb) { order.push('save'); cb(); }, destroy(cb) { order.push('destroy'); cb(); } };
    for (const k of Object.keys(sess)) if (typeof sess[k] !== 'function') Object.defineProperty(sess, k, { enumerable: true, writable: true, configurable: true, value: sess[k] });
    const services = { auth: { authenticate: async () => authResult, changePassword: async () => changeResult }, audit: { recordAuth: async (req, action, uid, d) => { audits.push([action, uid, d]); } } };
    const c = authController({ services, config });
    const res = { body: null, json(b) { this.body = b; }, clearCookie(n, o) { cleared.push([n, o]); } };
    const req = { session: sess, secure: secureReq, valid: { body: { email: 'o@shop.pk', password: GOOD, currentPassword: GOOD, newPassword: 'Another-Good-Pass-91' } }, owner: { id: 3, email: 'o@shop.pk', displayName: 'Shop Owner' } };
    return { c, req, res, order, audits, cleared, sess };
  }
  const OWNER = { id: 3, email: 'o@shop.pk', displayName: 'Shop Owner', passwordChangedAt: '2026-12-01 10:00:00' };
  it('login success: regenerates the session BEFORE writing owner data, sets the session contract, returns a fresh CSRF token', async () => {
    const t = setup({ authResult: { ok: true, user: OWNER }, session: { csrfToken: 'a'.repeat(64) } });
    await t.c.login(t.req, t.res);
    assert.deepEqual(t.order, ['regenerate', 'save']); assert.equal(t.sess.ownerId, 3); assert.ok(Number.isFinite(t.sess.authenticatedAt)); assert.equal(t.sess.pwdChangedAt, '2026-12-01 10:00:00');
    assert.match(t.sess.csrfToken, /^[0-9a-f]{64}$/); assert.notEqual(t.sess.csrfToken, 'a'.repeat(64)); assert.equal(t.res.body.data.csrfToken, t.sess.csrfToken);
    assert.deepEqual(Object.keys(t.res.body.data.owner).sort(), ['displayName', 'email']);
    assert.deepEqual(t.audits, [['auth.login', 3, null]]);
  });
  it('login failure: identical 401 for every reason; audit holds only a reason code; session untouched', async () => {
    const msgs = new Set();
    for (const reason of ['unknown_account', 'bad_password', 'locked', 'inactive']) {
      const t = setup({ authResult: { ok: false, reason, userId: reason === 'unknown_account' ? null : 3 } });
      const e = await t.c.login(t.req, t.res).catch((x) => x); assert.ok(e instanceof AppError); assert.equal(e.status, 401); msgs.add(`${e.code}|${e.message}`);
      assert.deepEqual(t.order, []); assert.equal(t.audits[0][0], 'auth.login_failed'); assert.deepEqual(t.audits[0][2], { reason });
      assert.ok(!JSON.stringify(t.audits).includes(GOOD) && !JSON.stringify(t.audits).includes('o@shop.pk'));
    }
    assert.equal(msgs.size, 1, [...msgs].join(' / '));
  });
  it('login is refused before looking at credentials when Secure cookies are on but the request is not HTTPS', async () => {
    let asked = false; const t = setup({ authResult: { ok: true, user: OWNER }, secureReq: false, config: { ...CONFIG, session: { ...CONFIG.session, secure: true } } });
    t.c = authController({ services: { auth: { authenticate: async () => { asked = true; } }, audit: {} }, config: { ...CONFIG, session: { ...CONFIG.session, secure: true } } });
    const e = await t.c.login(t.req, t.res).catch((x) => x); assert.equal(e.code, 'HTTPS_REQUIRED'); assert.equal(asked, false);
  });
  it('csrf bootstrap creates a token once and reuses it', async () => {
    const t = setup({}); delete t.sess.csrfToken; await t.c.csrf(t.req, t.res); const first = t.res.body.data.csrfToken; assert.match(first, /^[0-9a-f]{64}$/); await t.c.csrf(t.req, t.res); assert.equal(t.res.body.data.csrfToken, first);
  });
  it('session endpoint: no rotation while fresh; rotation (new id, new CSRF token, same owner) once old', async () => {
    const now = Date.now();
    const fresh = setup({ session: { ownerId: 3, authenticatedAt: now, rotatedAt: now, csrfToken: 'b'.repeat(64) } }); await fresh.c.session(fresh.req, fresh.res); assert.deepEqual(fresh.order, []); assert.equal(fresh.res.body.data.csrfToken, 'b'.repeat(64));
    const old = setup({ session: { ownerId: 3, authenticatedAt: now - 3600_000, rotatedAt: now - 3600_000, csrfToken: 'b'.repeat(64), pwdChangedAt: 'P' } }); await old.c.session(old.req, old.res);
    assert.deepEqual(old.order, ['regenerate', 'save']); assert.equal(old.sess.ownerId, 3); assert.equal(old.sess.pwdChangedAt, 'P'); assert.equal(old.sess.authenticatedAt, now - 3600_000, 'rotation must not extend the absolute lifetime');
    assert.notEqual(old.sess.csrfToken, 'b'.repeat(64)); assert.ok(old.sess.rotatedAt >= now);
  });
  it('logout: audit, destroy the session, clear the cookie with matching attributes', async () => {
    const t = setup({}); await t.c.logout(t.req, t.res);
    assert.deepEqual(t.order, ['destroy']); assert.deepEqual(t.audits, [['auth.logout', 3, null]]); assert.equal(t.cleared[0][0], 'dd.sid'); assert.deepEqual(t.cleared[0][1], { path: '/', httpOnly: true, secure: false, sameSite: 'strict' }); assert.deepEqual(t.res.body, { data: { loggedOut: true } });
  });
  it('password change success: audit, destroy current session, clear cookie, ask for a new login', async () => {
    const t = setup({ changeResult: { ok: true } }); await t.c.changePassword(t.req, t.res);
    assert.deepEqual(t.order, ['destroy']); assert.deepEqual(t.audits, [['auth.password_change', 3, null]]); assert.equal(t.cleared.length, 1); assert.deepEqual(t.res.body.data, { passwordChanged: true, reauthenticate: true });
  });
  it('password change failures map to safe errors and never destroy the session', async () => {
    const cases = { BAD_CURRENT: [400, 'INVALID_CURRENT_PASSWORD'], LOCKED: [429, 'RATE_LIMITED'], NOT_ALLOWED: [403, 'FORBIDDEN'], WEAK: [400, 'WEAK_PASSWORD'], SAME: [400, 'WEAK_PASSWORD'] };
    for (const [code, [status, ecode]] of Object.entries(cases)) {
      const t = setup({ changeResult: { ok: false, code, issues: ['Too short'] } }); const e = await t.c.changePassword(t.req, t.res).catch((x) => x);
      assert.deepEqual([e.status, e.code], [status, ecode]); assert.deepEqual(t.order, []); assert.deepEqual(t.audits[0], ['auth.password_change_failed', 3, { reason: code.toLowerCase() }]);
      assert.ok(!JSON.stringify(e.details || '').includes('Another-Good-Pass'));
    }
  });
});

describe('owner setup (admin-only) with a scripted database', () => {
  function setup({ existingUsers = 0 } = {}) {
    const lib = fakeBcrypt(); const seen = [];
    const conn = {
      async query(sql, params) { seen.push({ sql, params }); if (/COUNT/.test(sql)) return [[{ n: existingUsers }]]; if (/CALL sp_create_owner/.test(sql)) return [[[{ user_id: 1 }]]]; return [[]]; },
      async execute(sql, params) { seen.push({ sql, params }); if (/FROM users WHERE email/.test(sql)) return [[{ id: 1, email: params[0], display_name: 'Shop Owner', is_active: 1 }]]; return [[]]; },
    };
    return { admin: ownerAdmin({ conn, passwords: createPasswordService({ cost: 12, lib }) }), lib, seen };
  }
  it('creates the owner through sp_create_owner with a bcrypt hash; the plaintext is never sent to the database', async () => {
    const { admin, seen } = setup(); const r = await admin.create({ email: ' Owner@Shop.PK ', displayName: 'Shop Owner', password: GOOD });
    assert.deepEqual(r, { id: 1, email: 'owner@shop.pk' }); const call = seen.find((s) => /sp_create_owner/.test(s.sql)); assert.match(call.params[1], /^\$2b\$12\$/);
    assert.ok(!JSON.stringify(seen).includes(GOOD));
  });
  it('duplicate setup is refused when any user row exists', async () => { const { admin, seen } = setup({ existingUsers: 1 }); await assert.rejects(admin.create({ email: 'a@shop.pk', displayName: 'Shop Owner', password: GOOD }), /already exists/); assert.ok(!seen.some((s) => /sp_create_owner/.test(s.sql))); });
  it('weak passwords, bad emails and short names are refused before anything is hashed or written', async () => {
    for (const a of [{ email: 'a@shop.pk', displayName: 'Shop Owner', password: 'short' }, { email: 'not-an-email', displayName: 'Shop Owner', password: GOOD }, { email: 'a@shop.pk', displayName: 'ab', password: GOOD }]) {
      const { admin, lib, seen } = setup(); await assert.rejects(admin.create(a), OwnerAdminError); assert.equal(lib.calls.length, 0); assert.equal(seen.length, 0);
    }
  });
  it('reset-password clears the lockout, stamps password_changed_at and purges sessions; deactivate purges sessions', async () => {
    let t = setup(); await t.admin.resetPassword({ email: 'o@shop.pk', password: GOOD });
    const upd = t.seen.find((s) => /UPDATE users SET password_hash/.test(s.sql)); assert.match(upd.sql, /failed_login_attempts = 0, locked_until = NULL/); assert.match(upd.sql, /password_changed_at/); assert.ok(t.seen.some((s) => /DELETE FROM sessions/.test(s.sql)));
    t = setup(); await t.admin.deactivate({ email: 'o@shop.pk' }); assert.ok(t.seen.some((s) => /is_active = 0/.test(s.sql)) && t.seen.some((s) => /DELETE FROM sessions/.test(s.sql)));
  });
});

describe('static checks of the code base (no framework needed)', () => {
  const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  it('there are exactly 56 owner routes, all registered through the owner router (created with access "owner")', () => {
    let n = 0;
    for (const f of fs.readdirSync(path.join(ROOT, 'src/routes/owner')).filter((x) => x.endsWith('.routes.js'))) {
      const src = read('src/routes/owner', f); assert.match(src, /createRouter\(ctx\.registry, 'owner'/, f); n += (src.match(/^\s*r\.(get|post|patch|put|delete)\(/gm) || []).length;
    }
    assert.equal(n, 56);
  });
  it('app.js mounts the owner area behind session -> rate limit -> owner guard -> CSRF -> JSON check -> routes, in that order', () => {
    const line = read('src/app.js').split('\n').find((l) => l.includes("app.use('/api/owner'")); assert.ok(line);
    const order = ['sessionMiddleware', 'limiters.owner', 'requireOwner(', 'csrfProtection(', 'requireJsonBody', 'ownerRoutes(ctx)'].map((k) => line.indexOf(k)); assert.ok(order.every((i) => i > 0), JSON.stringify(order)); assert.deepEqual([...order].sort((a, b) => a - b), order);
  });
  it('public routes are mounted without any session middleware', () => { const line = read('src/app.js').split('\n').find((l) => l.includes("app.use('/api/public'")); assert.ok(!/session/i.test(line)); });
  it('auth routes: every non-public auth route sits behind the guard router; guards are mounted before the routes', () => {
    const src = read('src/routes/auth/index.js'); assert.ok(src.indexOf('closed.router.use(requireOwner') > 0 && src.indexOf('closed.router.use(requireOwner') < src.indexOf("closed.get('/session'"));
    assert.ok(src.indexOf('csrfProtection({ config })') > 0 && /open\.post\('\/login'[\s\S]*csrfProtection\(\{ config \}\), validate\(v\.login\)/.test(src), 'login is CSRF-protected');
    assert.ok(!/open\.(get|post|put|patch|delete)\('\/(register|setup|signup|users)/.test(src), 'no account-creation route');
  });
  it('no HTTP route creates, activates or resets an owner; account creation exists only in the admin-only service and script', () => {
    const allowed = new Set(['services/owner-admin.js', 'scripts/owner-admin.js']);
    for (const f of walk(path.join(ROOT, 'src')).concat(walk(path.join(ROOT, 'scripts')), walk(path.join(ROOT, 'seeds'))).filter((x) => x.endsWith('.js') && !x.endsWith('scan-secrets.js'))) {
      const rel = path.relative(ROOT, f).replace(/^src\//, '');
      if (allowed.has(rel)) continue;
      assert.ok(!/INSERT INTO users|sp_create_owner/.test(strip(fs.readFileSync(f, 'utf8'))), `${rel} must not create users`);
    }
    for (const f of walk(path.join(ROOT, 'src/routes')).concat(walk(path.join(ROOT, 'src/controllers')))) assert.ok(!/owner-admin|sp_create_owner|INSERT INTO users/.test(fs.readFileSync(f, 'utf8')), f);
  });
  it('the web server never reads admin database credentials or imports the admin scripts', () => {
    for (const f of walk(path.join(ROOT, 'src')).filter((x) => x.endsWith('.js'))) { const src = fs.readFileSync(f, 'utf8'); if (f.endsWith('config/index.js') || f.endsWith('services/owner-admin.js')) continue; assert.ok(!/DB_ADMIN|loadAdminDbConfig/.test(src), f); }
    assert.ok(!/owner-admin/.test(read('src/app.js') + read('src/server.js')));
  });
  it('no frontend-visible token storage or credential patterns anywhere in the server code', () => {
    for (const f of walk(path.join(ROOT, 'src')).filter((x) => x.endsWith('.js'))) { const src = strip(fs.readFileSync(f, 'utf8')); assert.ok(!/localStorage|sessionStorage/.test(src), f); assert.ok(!/res\.json\([^)]*(sessionID|session\.id|req\.sessionID|password_hash)/.test(src), f); }
  });
  it('no default or hard-coded owner credentials in code, migrations, env example or seeds', () => {
    const files = [...walk(path.join(ROOT, 'src')), ...walk(path.join(ROOT, 'seeds')), ...walk(path.join(ROOT, 'scripts')), ...walk(path.join(ROOT, '..', 'database', 'migrations'))].filter((x) => /\.(js|sql)$/.test(x));
    // migrations may define the sp_create_owner procedure (it takes the hash as a parameter) but must never contain a hash literal
    for (const f of files) { const src = strip(fs.readFileSync(f, 'utf8')); assert.ok(!/\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}/.test(src), `${f} contains a bcrypt hash`); if (f.endsWith('.js')) assert.ok(!/INSERT INTO users[^;]*VALUES/i.test(src) || /owner-admin/.test(f), `${f} inserts a user row`); }
  });
  it('the Phase 2A/2B database migrations are byte-for-byte unchanged (Phase 2C needs no schema change)', () => {
    const dir = path.join(ROOT, '..', 'database', 'migrations');
    for (const line of fs.readFileSync(path.join(dir, 'APPLIED-CHECKSUMS.txt'), 'utf8').split('\n').filter(Boolean)) {
      const [sum, rel] = line.trim().split(/\s+/); assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, '..', rel))).digest('hex'), sum, rel);
    }
  });
  it('.env.example holds placeholders only, keeps development and production sections apart, and no .env exists in the project', () => {
    const ex = read('.env.example');
    for (const l of ex.split('\n').filter((x) => /^(DB_.*PASSWORD|SESSION_SECRET)=/.test(x))) assert.match(l, /=(|change-me.*|replace-with.*)$/, l);
    assert.match(ex, /DEVELOPMENT/); assert.match(ex, /PRODUCTION/); assert.match(ex, /BCRYPT_COST/);
    assert.ok(!fs.existsSync(path.join(ROOT, '.env')));
  });
});
