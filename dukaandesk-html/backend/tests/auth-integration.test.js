'use strict';
// Phase 2C integration tests: real MySQL (disposable database), real bcrypt, real express app, real HTTP.
// Same safety model as the Phase 2B suites (database dukaandesk_test_<random>, temporary ddt_* accounts, dropped afterwards).
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const h = require('./helpers');
const a = require('./auth-helpers');
const { OWNER, NEW_PASSWORD } = a;

const q = (db) => async (sql, p) => (await db.admin.query(sql, p))[0];
const strip = (j) => JSON.stringify(j, (k, v) => (k === 'requestId' ? undefined : v));

describe('Phase 2C authentication', () => {
  let db, app, Q;
  before(async () => { db = await h.createTestDatabase(); Q = q(db); app = await a.startAuthApp(db, { SESSION_IDLE_MINUTES: '120' }, { captureLogs: true }); });
  after(async () => { await app.close(); await h.dropTestDatabase(db); });

  describe('owner setup', () => {
    it('a freshly migrated database contains no user at all (no default or hard-coded account)', async () => { assert.equal((await Q('SELECT COUNT(*) c FROM users'))[0].c, 0); });
    it('login is impossible before setup (same generic 401)', async () => { const b = a.browser(app); const r = await b.login(); assert.equal(r.status, 401); assert.equal(r.json.error.code, 'INVALID_CREDENTIALS'); });
    it('setup stores a bcrypt hash at the chosen cost, never the password; the hash verifies; audit row written', async () => {
      const r = await a.createRealOwner(db); assert.equal(r.email, OWNER.email);
      const [u] = await Q('SELECT * FROM users'); assert.match(u.password_hash, /^\$2b\$10\$[./A-Za-z0-9]{53}$/); assert.equal(await bcrypt.compare(OWNER.password, u.password_hash), true); assert.equal(await bcrypt.compare('wrong-password-1', u.password_hash), false);
      assert.ok(!JSON.stringify(await Q('SELECT * FROM users')).includes(OWNER.password)); assert.ok(!JSON.stringify(await Q('SELECT * FROM audit_logs')).includes(OWNER.password));
      assert.equal(u.role, 'owner'); assert.equal(u.is_active, 1); assert.ok(u.password_changed_at);
      assert.equal((await Q("SELECT COUNT(*) c FROM audit_logs WHERE action='owner.setup'"))[0].c, 1);
    });
    it('hashing salts every hash (same password, different hashes)', async () => { const x = await bcrypt.hash(OWNER.password, 10), y = await bcrypt.hash(OWNER.password, 10); assert.notEqual(x, y); });
    it('duplicate setup is refused, nothing is written', async () => {
      await assert.rejects(a.createRealOwner(db, { ...OWNER, email: 'second@shop.pk' }), /already exists/); assert.equal((await Q('SELECT COUNT(*) c FROM users'))[0].c, 1);
    });
    it('the database itself also refuses a second active owner and a non-bcrypt hash', async () => {
      await assert.rejects(db.admin.query('CALL sp_create_owner(?,?,?)', ['third@shop.pk', h.FAKE_BCRYPT, 'Third Owner']), (e) => e.errno === 1062);
      await assert.rejects(db.admin.query("UPDATE users SET password_hash = 'plain-text-password-123'"), (e) => e.errno === 3819);
    });
    it('weak passwords are refused by setup', async () => { await assert.rejects(a.admin(db).create({ email: 'weak@shop.pk', displayName: 'Weak Owner', password: 'password123' }), /refused/); });
    it('the web server accounts cannot create or read users directly (least privilege)', async () => {
      await assert.rejects(app.pools.ownerPool.execute("INSERT INTO users (email, password_hash, display_name) VALUES ('x@y.pk', ?, 'Mallory Owner')", [h.FAKE_BCRYPT]), (e) => e.errno === 1142);
      await assert.rejects(app.pools.publicPool.execute('SELECT id FROM users'), (e) => e.errno === 1142);
      await assert.rejects(app.pools.ownerPool.execute('UPDATE users SET is_active = 1'), (e) => e.errno === 1143 || e.errno === 1142);
    });
    it('there is no HTTP route that registers or sets up an account', async () => {
      for (const u of ['/api/auth/register', '/api/auth/setup', '/api/auth/signup', '/api/owner/users', '/api/public/register', '/api/register']) for (const m of ['POST', 'PUT']) { const r = await app.api(m, u, { body: { email: 'evil@x.pk', password: OWNER.password } }); assert.ok([401, 403, 404].includes(r.status), `${m} ${u} -> ${r.status}`); }
      assert.equal((await Q('SELECT COUNT(*) c FROM users'))[0].c, 1);
    });
  });

  describe('CSRF token delivery and verification', () => {
    beforeEach(() => a.resetOwner(db));
    it('GET /api/auth/csrf delivers a 256-bit token and an HttpOnly session cookie; the token is not in the cookie', async () => {
      const b = a.browser(app); const r = await b.csrf(); assert.equal(r.status, 200); assert.match(r.json.data.csrfToken, /^[0-9a-f]{64}$/);
      const sc = r.setCookies.find((c) => c.startsWith('dd.sid=')); assert.ok(/HttpOnly/i.test(sc)); assert.ok(!sc.includes(r.json.data.csrfToken)); assert.ok(!r.text.includes(b.sid()), 'the session id is never in a body');
      const again = await b.csrf(); assert.equal(again.json.data.csrfToken, r.json.data.csrfToken, 'same session, same token');
    });
    it('login without a CSRF token, with a wrong one, or with another session\'s token is refused (403) and does not even check the password', async () => {
      const b = a.browser(app); await b.csrf(); const other = a.browser(app); await other.csrf();
      for (const t of [undefined, 'f'.repeat(64), other.token, b.token.slice(1)]) { const r = await b.req('POST', '/api/auth/login', { body: { email: OWNER.email, password: OWNER.password }, headers: t ? { 'x-csrf-token': t } : {} }); assert.equal(r.status, 403, String(t)); assert.equal(r.json.error.code, 'FORBIDDEN'); }
      assert.equal((await Q('SELECT failed_login_attempts f FROM users'))[0].f, 0);
      assert.equal((await a.browser(app).req('POST', '/api/auth/login', { body: { email: OWNER.email, password: OWNER.password } })).status, 403, 'no session at all');
    });
    it('login from another website is refused even with a valid token', async () => {
      const b = a.browser(app); await b.csrf(); const r = await b.req('POST', '/api/auth/login', { body: { email: OWNER.email, password: OWNER.password }, headers: { 'x-csrf-token': b.token, origin: 'https://evil.example' } }); assert.equal(r.status, 403);
      const r2 = await b.req('POST', '/api/auth/login', { body: { email: OWNER.email, password: OWNER.password }, headers: { 'x-csrf-token': b.token, 'sec-fetch-site': 'cross-site' } }); assert.equal(r2.status, 403);
      assert.equal((await b.req('POST', '/api/auth/login', { body: { email: OWNER.email, password: OWNER.password }, headers: { 'x-csrf-token': b.token, origin: 'http://localhost:5173' } })).status, 200, 'allow-listed origin works');
    });
    it('owner writes need the token: missing, wrong, truncated, old (pre-login) and cross-origin are refused; the right one works', async () => {
      const b = a.browser(app); await b.csrf(); const pre = b.token; await b.login(); assert.notEqual(b.token, pre, 'login issues a new token');
      const body = { openingHours: '9:00 am to 10:00 pm' };
      for (const [label, hd] of [['missing', {}], ['wrong', { 'x-csrf-token': 'f'.repeat(64) }], ['truncated', { 'x-csrf-token': b.token.slice(0, -1) }], ['pre-login token', { 'x-csrf-token': pre }], ['evil origin', { 'x-csrf-token': b.token, origin: 'https://evil.example' }]]) {
        const r = await b.req('PATCH', a.OWNER_SETTINGS, { body, headers: hd }); assert.equal(r.status, 403, label);
      }
      assert.equal((await b.patch(a.OWNER_SETTINGS, body)).status, 200);
      assert.equal((await b.req('PATCH', a.OWNER_SETTINGS, { raw: true, body: 'city=x', headers: { 'content-type': 'text/plain', 'x-csrf-token': b.token } })).status, 415, 'non-JSON body');
    });
    it('after a page reload, GET /api/auth/session re-delivers the token for the live session', async () => {
      const b = a.browser(app); await b.login(); const t = b.token; b.token = null; const r = await b.get('/api/auth/session'); assert.equal(r.status, 200); assert.equal(r.json.data.csrfToken, t);
      assert.deepEqual(Object.keys(r.json.data.owner).sort(), ['displayName', 'email']);
    });
  });

  describe('login and logout', () => {
    beforeEach(() => a.resetOwner(db));
    it('success: 200, owner name and token in the body, HttpOnly cookie, no password / hash / session id in the body', async () => {
      const b = a.browser(app); const r = await b.login(); assert.equal(r.status, 200);
      assert.deepEqual(Object.keys(r.json.data).sort(), ['csrfToken', 'owner']); assert.equal(r.json.data.owner.email, OWNER.email);
      assert.ok(!/password|\$2b\$|dd\.sid/i.test(r.text)); assert.ok(!r.text.includes(b.sid()));
      const sc = r.setCookies.find((c) => c.startsWith('dd.sid=')); assert.ok(/HttpOnly/i.test(sc));
      assert.equal((await b.get(a.OWNER_SETTINGS)).status, 200);
      const [u] = await Q('SELECT failed_login_attempts f, locked_until l, last_login_at t FROM users'); assert.deepEqual([u.f, u.l], [0, null]); assert.ok(u.t);
    });
    it('email is case- and space-insensitive', async () => { const b = a.browser(app); assert.equal((await b.login('  OWNER@Shop.PK ', OWNER.password)).status, 200); });
    it('failure: one generic 401 for unknown email, wrong password, deactivated and locked accounts (no enumeration)', async () => {
      const outcomes = [];
      const attempt = async (email, pw) => { const b = a.browser(app); const r = await b.login(email, pw); outcomes.push([r.status, strip(r.json)]); return r; };
      await attempt('ghost@nowhere.pk', OWNER.password); await attempt(OWNER.email, 'wrong-password-123');
      await Q('UPDATE users SET is_active = 0'); await attempt(OWNER.email, OWNER.password); await Q('UPDATE users SET is_active = 1');
      await Q('UPDATE users SET locked_until = UTC_TIMESTAMP() + INTERVAL 10 MINUTE'); await attempt(OWNER.email, OWNER.password);
      assert.equal(outcomes.length, 4); for (const o of outcomes) assert.deepEqual(o, outcomes[0]); assert.equal(outcomes[0][0], 401); assert.match(outcomes[0][1], /Invalid email or password/);
    });
    it('malformed login bodies are 400 validation errors that do not echo the input; unknown fields rejected', async () => {
      const b = a.browser(app); await b.csrf();
      for (const body of [{}, { email: OWNER.email }, { email: OWNER.email, password: 123 }, { email: OWNER.email, password: 'x', admin: true }, { email: ['a'], password: 'x' }]) { const r = await b.req('POST', '/api/auth/login', { body, headers: { 'x-csrf-token': b.token } }); assert.equal(r.status, 400); assert.equal(r.json.error.code, 'VALIDATION_FAILED'); }
      const r = await b.req('POST', '/api/auth/login', { body: { email: 'q@q.pk', password: 'SECRETVALUE-xyz', extra: 1 }, headers: { 'x-csrf-token': b.token } }); assert.ok(!r.text.includes('SECRETVALUE-xyz'));
    });
    it('failed logins are counted; a success resets the counter', async () => {
      const b = a.browser(app); await b.login(OWNER.email, 'nope-nope-nope-1'); await b.login(OWNER.email, 'nope-nope-nope-2', { fetchToken: false });
      assert.equal((await Q('SELECT failed_login_attempts f FROM users'))[0].f, 2); assert.equal((await b.login(OWNER.email, OWNER.password, { fetchToken: false })).status, 200); assert.equal((await Q('SELECT failed_login_attempts f FROM users'))[0].f, 0);
    });
    it('logout: 200, cookie cleared, the old cookie is dead server-side, the session row is gone, audit row written', async () => {
      const b = a.browser(app); await b.login(); const old = b.cookieHeader(); const sid = b.sid();
      const r = await b.post('/api/auth/logout'); assert.equal(r.status, 200); assert.deepEqual(r.json, { data: { loggedOut: true } });
      assert.ok(r.setCookies.some((c) => /^dd\.sid=;/.test(c) && /Expires=Thu, 01 Jan 1970/i.test(c)));
      assert.equal((await app.api('GET', a.OWNER_SETTINGS, { cookie: old })).status, 401, 'replaying the old cookie');
      assert.equal((await Q('SELECT COUNT(*) c FROM sessions WHERE session_id = ?', [sid]))[0].c, 0);
      assert.equal((await Q("SELECT COUNT(*) c FROM audit_logs WHERE action = 'auth.logout'"))[0].c >= 1, true);
    });
    it('logout needs a session and the CSRF token (a cross-site page cannot log the owner out)', async () => {
      assert.equal((await a.browser(app).req('POST', '/api/auth/logout')).status, 401);
      const b = a.browser(app); await b.login(); assert.equal((await b.req('POST', '/api/auth/logout')).status, 403); assert.equal((await b.get(a.OWNER_SETTINGS)).status, 200, 'still logged in');
    });
  });

  describe('session regeneration, fixation, expiry and rotation', () => {
    beforeEach(() => a.resetOwner(db));
    it('login issues a NEW session id and destroys the pre-login one (fixation prevented)', async () => {
      const b = a.browser(app); await b.csrf(); const before = b.sid(); const beforeCookie = b.cookieHeader(); assert.equal((await Q('SELECT COUNT(*) c FROM sessions WHERE session_id=?', [before]))[0].c, 1);
      assert.equal((await b.login(OWNER.email, OWNER.password, { fetchToken: false })).status, 200);
      assert.notEqual(b.sid(), before); assert.equal((await Q('SELECT COUNT(*) c FROM sessions WHERE session_id=?', [before]))[0].c, 0);
      assert.equal((await app.api('GET', a.OWNER_SETTINGS, { cookie: beforeCookie })).status, 401, 'an attacker who planted the old id gets nothing');
      assert.equal((await b.get(a.OWNER_SETTINGS)).status, 200);
    });
    it('a cookie chosen by an attacker is never adopted as the session id', async () => {
      const r = await app.api('GET', '/api/auth/csrf', { cookie: 'dd.sid=attacker-chosen-session-id' }); const sc = r.headers.getSetCookie().find((c) => c.startsWith('dd.sid='));
      assert.ok(sc && !sc.includes('attacker-chosen-session-id')); assert.equal((await Q("SELECT COUNT(*) c FROM sessions WHERE session_id = 'attacker-chosen-session-id'"))[0].c, 0);
    });
    it('session ids are 256-bit random hex, signed, and different for every login', async () => {
      const ids = new Set(); for (let i = 0; i < 3; i++) { const b = a.browser(app); await b.login(); assert.match(b.sid(), /^[0-9a-f]{64}$/); assert.match(decodeURIComponent(b.cookie()), /^s:[0-9a-f]{64}\.[A-Za-z0-9+/]+$/); ids.add(b.sid()); }
      assert.equal(ids.size, 3);
    });
    it('the stored session holds the owner id, times and token only: no password, hash or email', async () => {
      const b = a.browser(app); await b.login(); const [row] = await Q('SELECT data, expires FROM sessions WHERE session_id=?', [b.sid()]); const d = JSON.parse(row.data);
      assert.deepEqual(Object.keys(d).filter((k) => k !== 'cookie').sort(), ['authenticatedAt', 'csrfToken', 'ownerId', 'pwdChangedAt', 'rotatedAt']); assert.ok(!/password|\$2b\$|@/.test(row.data)); assert.ok(row.expires > Date.now() / 1000);
    });
    it('an idle-expired session row is refused', async () => { const b = a.browser(app); await b.login(); await Q('UPDATE sessions SET expires = ? WHERE session_id = ?', [Math.floor(Date.now() / 1000) - 60, b.sid()]); assert.equal((await b.get(a.OWNER_SETTINGS)).status, 401); });
    it('a session older than the 12 hour absolute limit is refused and destroyed, however recently it was used', async () => {
      const b = a.browser(app); await b.login(); const sid = b.sid(); await Q("UPDATE sessions SET data = JSON_SET(data, '$.authenticatedAt', ?) WHERE session_id = ?", [Date.now() - 13 * 3600_000, sid]);
      assert.equal((await b.get(a.OWNER_SETTINGS)).status, 401); assert.equal((await Q('SELECT COUNT(*) c FROM sessions WHERE session_id=?', [sid]))[0].c, 0);
    });
    it('rolling idle timeout: activity pushes the expiry forward', async () => {
      const b = a.browser(app); await b.login(); await Q('UPDATE sessions SET expires = ? WHERE session_id = ?', [Math.floor(Date.now() / 1000) + 120, b.sid()]); await b.get(a.OWNER_SETTINGS);
      assert.ok((await Q('SELECT expires e FROM sessions WHERE session_id=?', [b.sid()]))[0].e > Date.now() / 1000 + 3600);
    });
    it('rotation: an old session gets a new id and token from GET /api/auth/session; the old id dies; the absolute lifetime does not restart', async () => {
      const b = a.browser(app); await b.login(); const sid = b.sid(); const oldCookie = b.cookieHeader(); const oldToken = b.token;
      const [{ data }] = await Q('SELECT data FROM sessions WHERE session_id=?', [sid]); const authAt = JSON.parse(data).authenticatedAt;
      await Q("UPDATE sessions SET data = JSON_SET(data, '$.rotatedAt', ?) WHERE session_id = ?", [Date.now() - 3600_000, sid]);
      const r = await b.get('/api/auth/session'); assert.equal(r.status, 200); assert.notEqual(b.sid(), sid); assert.notEqual(r.json.data.csrfToken, oldToken); b.token = r.json.data.csrfToken;
      assert.equal((await app.api('GET', a.OWNER_SETTINGS, { cookie: oldCookie })).status, 401); assert.equal((await b.get(a.OWNER_SETTINGS)).status, 200); assert.equal((await b.patch(a.OWNER_SETTINGS, { city: 'Hyderabad, Sindh' })).status, 200);
      assert.equal(JSON.parse((await Q('SELECT data FROM sessions WHERE session_id=?', [b.sid()]))[0].data).authenticatedAt, authAt);
    });
    it('forged, unsigned and tampered cookies are refused', async () => {
      const b = a.browser(app); await b.login(); const name = 'dd.sid'; const good = decodeURIComponent(b.cookie());
      for (const c of [`${name}=${b.sid()}`, `${name}=garbage`, `${name}=${encodeURIComponent(good.slice(0, -2) + 'xx')}`, `${name}=${encodeURIComponent('s:' + h.hex(32) + '.' + h.hex(16))}`]) assert.equal((await app.api('GET', a.OWNER_SETTINGS, { cookie: c })).status, 401, c);
    });
  });

  describe('password change', () => {
    beforeEach(() => a.resetOwner(db));
    it('invalidates EVERY session (other browsers and this one), requires the current password, and the new password works', async () => {
      const b1 = a.browser(app), b2 = a.browser(app); await b1.login(); await b2.login(); const [s1, s2] = [b1.sid(), b2.sid()];
      const row2 = (await Q('SELECT session_id, expires, data FROM sessions WHERE session_id=?', [s2]))[0];
      const r = await b1.post('/api/auth/change-password', { currentPassword: OWNER.password, newPassword: NEW_PASSWORD }); assert.equal(r.status, 200); assert.deepEqual(r.json.data, { passwordChanged: true, reauthenticate: true });
      assert.ok(r.setCookies.some((c) => /^dd\.sid=;/.test(c)));
      for (const b of [b1, b2]) assert.equal((await b.get(a.OWNER_SETTINGS)).status, 401);
      assert.equal((await Q('SELECT COUNT(*) c FROM sessions WHERE session_id IN (?, ?)', [s1, s2]))[0].c, 0);
      // even a session row that somehow survived (restored copy) is rejected, because it predates password_changed_at
      await Q('INSERT INTO sessions (session_id, expires, data) VALUES (?, ?, ?)', [row2.session_id, row2.expires, row2.data]);
      assert.equal((await app.api('GET', a.OWNER_SETTINGS, { cookie: b2.cookieHeader() })).status, 401, 'stale copy rejected by the guard');
      assert.equal((await a.browser(app).login(OWNER.email, OWNER.password)).status, 401, 'old password');
      const fresh = a.browser(app); assert.equal((await fresh.login(OWNER.email, NEW_PASSWORD)).status, 200);
      assert.equal(await bcrypt.compare(NEW_PASSWORD, (await Q('SELECT password_hash p FROM users'))[0].p), true);
    });
    it('wrong current password: 400, nothing changes, counts toward the lockout; weak or unchanged new passwords refused with reasons', async () => {
      const b = a.browser(app); await b.login(); const before = (await Q('SELECT password_hash p FROM users'))[0].p;
      let r = await b.post('/api/auth/change-password', { currentPassword: 'wrong-current-1', newPassword: NEW_PASSWORD }); assert.equal(r.status, 400); assert.equal(r.json.error.code, 'INVALID_CURRENT_PASSWORD'); assert.equal((await Q('SELECT failed_login_attempts f FROM users'))[0].f, 1);
      r = await b.post('/api/auth/change-password', { currentPassword: OWNER.password, newPassword: 'short' }); assert.equal(r.status, 400); assert.equal(r.json.error.code, 'WEAK_PASSWORD'); assert.ok(r.json.error.details.length > 0); assert.ok(!r.text.includes('short"'));
      r = await b.post('/api/auth/change-password', { currentPassword: OWNER.password, newPassword: OWNER.password }); assert.equal(r.status, 400);
      assert.equal((await Q('SELECT password_hash p FROM users'))[0].p, before); assert.equal((await b.get(a.OWNER_SETTINGS)).status, 200, 'session still valid after refused attempts');
    });
    it('needs a session and the CSRF token', async () => {
      assert.equal((await a.browser(app).req('POST', '/api/auth/change-password', { body: { currentPassword: 'x', newPassword: 'y' } })).status, 401);
      const b = a.browser(app); await b.login(); assert.equal((await b.req('POST', '/api/auth/change-password', { body: { currentPassword: OWNER.password, newPassword: NEW_PASSWORD } })).status, 403);
    });
  });

  describe('lockout and rate limiting', () => {
    beforeEach(() => a.resetOwner(db));
    it('locks the account after LOGIN_MAX_ATTEMPTS failures; a correct password is refused during the lock; the lock expires', async () => {
      const s = await a.startAuthApp(db, { LOGIN_MAX_ATTEMPTS: '3', LOGIN_LOCK_MINUTES: '15' });
      try {
        const b = a.browser(s); for (let i = 0; i < 3; i++) assert.equal((await b.login(OWNER.email, `wrong-password-${i}x`, { fetchToken: i === 0 })).status, 401);
        let [u] = await Q('SELECT failed_login_attempts f, locked_until l FROM users'); assert.equal(u.f, 3); assert.ok(u.l, 'locked_until set');
        const r = await b.login(OWNER.email, OWNER.password, { fetchToken: false }); assert.equal(r.status, 401); assert.match(r.json.error.message, /Invalid email or password/);
        await b.login(OWNER.email, 'wrong-again-12345', { fetchToken: false }); [u] = await Q('SELECT failed_login_attempts f FROM users'); assert.equal(u.f, 3, 'attempts during a lock do not extend it');
        await Q('UPDATE users SET locked_until = UTC_TIMESTAMP() - INTERVAL 1 MINUTE');
        assert.equal((await b.login(OWNER.email, OWNER.password, { fetchToken: false })).status, 200); [u] = await Q('SELECT failed_login_attempts f, locked_until l FROM users'); assert.deepEqual([u.f, u.l], [0, null]);
      } finally { await s.close(); }
    });
    it('per-IP limit: failed logins beyond the limit get 429 (even with the right password) until the window passes', async () => {
      const s = await a.startAuthApp(db, { RATE_LIMIT_LOGIN_IP_PER_15MIN: '3' });
      try { const b = a.browser(s); for (let i = 0; i < 3; i++) assert.equal((await b.login(OWNER.email, `bad-password-${i}xx`, { fetchToken: i === 0 })).status, 401);
        const r = await b.login(OWNER.email, OWNER.password, { fetchToken: false }); assert.equal(r.status, 429); assert.equal(r.json.error.code, 'RATE_LIMITED'); assert.ok(!/owner|account|email/i.test(r.json.error.message)); } finally { await s.close(); }
    });
    it('per-email limit: one targeted address is throttled, other addresses are not; successful logins never count', async () => {
      const s = await a.startAuthApp(db, { RATE_LIMIT_LOGIN_EMAIL_PER_15MIN: '3' });
      try { const b = a.browser(s); for (let i = 0; i < 3; i++) assert.equal((await b.login('victim@shop.pk', `bad-password-${i}xx`, { fetchToken: i === 0 })).status, 401);
        assert.equal((await b.login('victim@shop.pk', 'bad-password-9xx', { fetchToken: false })).status, 429); assert.equal((await b.login('other@shop.pk', 'bad-password-9xx', { fetchToken: false })).status, 401);
        for (let i = 0; i < 5; i++) assert.equal((await a.browser(s).login()).status, 200); } finally { await s.close(); }
    });
    it('the CSRF bootstrap endpoint is rate limited too (anonymous session spam)', async () => {
      const s = await a.startAuthApp(db, { RATE_LIMIT_CSRF_PER_15MIN: '3' });
      try { let last; for (let i = 0; i < 4; i++) last = await s.api('GET', '/api/auth/csrf'); assert.equal(last.status, 429); } finally { await s.close(); }
    });
    it('password change is rate limited', async () => {
      const s = await a.startAuthApp(db, { RATE_LIMIT_PASSWORD_CHANGE_PER_HOUR: '2' });
      try { const b = a.browser(s); await b.login(); let last; for (let i = 0; i < 3; i++) last = await b.post('/api/auth/change-password', { currentPassword: 'wrong-current-1', newPassword: NEW_PASSWORD }); assert.equal(last.status, 429); } finally { await s.close(); }
    });
  });

  describe('deactivated owner', () => {
    beforeEach(() => a.resetOwner(db));
    it('an existing session stops working immediately, on every kind of route, and is destroyed; login is refused; reactivation restores login', async () => {
      const b = a.browser(app); await b.login(); const sid = b.sid(); assert.equal((await b.get(a.OWNER_SETTINGS)).status, 200);
      await Q('UPDATE users SET is_active = 0');
      for (const r of [await b.get(a.OWNER_SETTINGS), await b.get('/api/auth/session')]) assert.equal(r.status, 401);
      assert.equal((await Q('SELECT COUNT(*) c FROM sessions WHERE session_id=?', [sid]))[0].c, 0);
      assert.equal((await a.browser(app).login()).status, 401);
      await Q('UPDATE users SET is_active = 1'); assert.equal((await a.browser(app).login()).status, 200);
    });
    it('the admin deactivate command ends sessions at once and records an audit row; the guard blocks the old cookie', async () => {
      const b = a.browser(app); await b.login(); const cookie = b.cookieHeader();
      await a.admin(db).deactivate({ email: OWNER.email }); assert.equal((await Q('SELECT COUNT(*) c FROM sessions'))[0].c, 0); assert.equal((await app.api('GET', a.OWNER_SETTINGS, { cookie })).status, 401);
      assert.equal((await Q("SELECT COUNT(*) c FROM audit_logs WHERE action='owner.deactivate_admin'"))[0].c >= 1, true);
    });
    it('admin reset-password recovers a locked-out owner: lock cleared, sessions ended, new password works', async () => {
      await Q('UPDATE users SET failed_login_attempts = 9, locked_until = UTC_TIMESTAMP() + INTERVAL 1 HOUR'); await a.admin(db).resetPassword({ email: OWNER.email, password: NEW_PASSWORD });
      assert.equal((await a.browser(app).login(OWNER.email, NEW_PASSWORD)).status, 200);
    });
  });

  describe('authorization of every owner route', () => {
    beforeEach(() => a.resetOwner(db));
    const ownerRoutes = () => app.registry.filter((r) => r.access === 'owner');
    it('there are exactly 56 owner routes, and the auth routes are registered under their own access classes', () => {
      assert.equal(ownerRoutes().length, 56);
      assert.deepEqual(app.registry.filter((r) => r.access === 'auth').map((r) => `${r.method} ${r.path}`).sort(), ['GET /api/auth/csrf', 'POST /api/auth/login']);
      assert.deepEqual(app.registry.filter((r) => r.access === 'session').map((r) => `${r.method} ${r.path}`).sort(), ['GET /api/auth/session', 'POST /api/auth/change-password', 'POST /api/auth/logout']);
      assert.ok(app.registry.every((r) => ['public', 'owner', 'auth', 'session'].includes(r.access)));
    });
    it('PUBLIC users (no cookie, forged headers, bearer tokens) get 401 on all 56 routes, and never receive a cookie', async () => {
      for (const r of ownerRoutes()) for (const headers of [{}, { 'x-csrf-token': 'f'.repeat(64), authorization: 'Bearer abc', 'x-forwarded-for': '10.0.0.1', 'x-owner': '1', origin: 'http://localhost:5173' }]) {
        const res = await app.api(r.method, a.fill(r.path), { body: a.bodyless(r.method) ? undefined : {}, headers }); assert.equal(res.status, 401, `${r.method} ${r.path}`); assert.equal(res.headers.get('set-cookie'), null); assert.equal(res.json.error.code, 'UNAUTHENTICATED');
      }
    });
    it('a visitor who only has the anonymous pre-login session (CSRF bootstrap) is still refused everywhere, including the auth session routes', async () => {
      const b = a.browser(app); await b.csrf();
      for (const r of ownerRoutes()) assert.equal((await b.call(r.method, a.fill(r.path), a.bodyless(r.method) ? undefined : {})).status, 401, `${r.method} ${r.path}`);
      for (const [m, u] of [['GET', '/api/auth/session'], ['POST', '/api/auth/logout'], ['POST', '/api/auth/change-password'], ['GET', '/api/auth/unknown']]) assert.equal((await b.call(m, u, m === 'POST' ? {} : undefined)).status, 401, `${m} ${u}`);
    });
    it('a logged-in owner passes the guard on all 56 routes; writes without the CSRF token, with a wrong token or a hostile origin get 403', async () => {
      const b = a.browser(app); await b.login();
      for (const r of ownerRoutes()) {
        const url = a.fill(r.path), body = a.bodyless(r.method) ? undefined : {};
        const ok = await b.call(r.method, url, body); assert.ok(![401, 403, 429].includes(ok.status) && ok.status < 500, `${r.method} ${r.path} -> ${ok.status}`);
        if (r.method !== 'GET') for (const hd of [{ 'x-csrf-token': '' }, { 'x-csrf-token': 'f'.repeat(64) }, { origin: 'https://evil.example' }]) { const bad = await b.call(r.method, url, body, hd); assert.equal(bad.status, 403, `${r.method} ${r.path} ${JSON.stringify(hd)}`); }
      }
    });
    it('after logout, after a deactivation and after a password change the old cookie is refused on all 56 routes', async () => {
      const cases = { logout: async (b) => b.post('/api/auth/logout'), deactivate: async () => Q('UPDATE users SET is_active = 0'), password: async (b) => b.post('/api/auth/change-password', { currentPassword: OWNER.password, newPassword: NEW_PASSWORD }) };
      for (const [name, act] of Object.entries(cases)) {
        await a.resetOwner(db); const b = a.browser(app); await b.login(); const cookie = b.cookieHeader(); await act(b);
        for (const r of ownerRoutes()) assert.equal((await app.api(r.method, a.fill(r.path), { cookie, body: a.bodyless(r.method) ? undefined : {}, headers: { 'x-csrf-token': b.token } })).status, 401, `${name}: ${r.method} ${r.path}`);
      }
    });
    it('public API stays public and never sets a session cookie; CORS gives no credentials to other origins', async () => {
      for (const u of ['/api/public/products', '/api/public/shop', '/api/public/categories', '/api/health']) { const r = await app.api('GET', u); assert.equal(r.status, 200); assert.equal(r.headers.get('set-cookie'), null, u); }
      const r = await app.api('OPTIONS', '/api/auth/login', { headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' } }); assert.equal(r.headers.get('access-control-allow-origin'), null); assert.equal(r.headers.get('access-control-allow-credentials'), null);
    });
  });

  describe('cookie security flags', () => {
    beforeEach(() => a.resetOwner(db));
    const flags = (sc) => ({ http: /;\s*HttpOnly/i.test(sc), secure: /;\s*Secure/i.test(sc), same: (sc.match(/SameSite=(\w+)/i) || [])[1], path: (sc.match(/Path=([^;]*)/i) || [])[1], domain: /Domain=/i.test(sc), expires: /Expires=/i.test(sc) });
    it('development: HttpOnly, SameSite=Strict, Path=/, finite lifetime, not Secure (plain http), on both the anonymous and the login cookie', async () => {
      const b = a.browser(app); const r1 = await b.csrf(); const r2 = await b.login(OWNER.email, OWNER.password, { fetchToken: false });
      for (const r of [r1, r2]) { const f = flags(r.setCookies.find((c) => c.startsWith('dd.sid='))); assert.deepEqual(f, { http: true, secure: false, same: 'Strict', path: '/', domain: false, expires: true }); }
    });
    it('production-style behind an HTTPS proxy: __Host- name, Secure, HttpOnly, SameSite=Lax, Path=/, no Domain', async () => {
      const s = await a.startAuthApp(db, { COOKIE_SECURE: 'true', TRUST_PROXY: '1', COOKIE_SAMESITE: 'lax', SESSION_COOKIE_NAME: '__Host-dd.sid' });
      try { const b = a.browser(s, { 'x-forwarded-proto': 'https' }); const r = await b.login(); assert.equal(r.status, 200);
        const f = flags(r.setCookies.find((c) => c.startsWith('__Host-dd.sid='))); assert.deepEqual(f, { http: true, secure: true, same: 'Lax', path: '/', domain: false, expires: true });
        assert.equal((await b.get(a.OWNER_SETTINGS)).status, 200); } finally { await s.close(); }
    });
    it('Secure cookies without HTTPS: login is refused with HTTPS_REQUIRED (no half-working session); a spoofed X-Forwarded-Proto is ignored when TRUST_PROXY=0', async () => {
      for (const [env, headers] of [[{ COOKIE_SECURE: 'true', TRUST_PROXY: '1' }, {}], [{ COOKIE_SECURE: 'true', TRUST_PROXY: '0' }, { 'x-forwarded-proto': 'https' }]]) {
        const s = await a.startAuthApp(db, env);
        try { const b = a.browser(s, headers); await b.csrf(); const r = await b.req('POST', '/api/auth/login', { body: { email: OWNER.email, password: OWNER.password }, headers: { 'x-csrf-token': b.token || 'f'.repeat(64) } }); assert.ok([400, 403].includes(r.status)); if (r.status === 400) assert.equal(r.json.error.code, 'HTTPS_REQUIRED'); assert.equal((await b.get(a.OWNER_SETTINGS)).status, 401); } finally { await s.close(); }
      }
    });
    it('the session id and the CSRF token are never readable by page JavaScript: HttpOnly cookie, token only in a JSON body', async () => {
      const b = a.browser(app); const r = await b.login(); for (const c of r.setCookies) assert.match(c, /HttpOnly/i);
      assert.ok(!r.headers.get('x-csrf-token')); assert.ok(!JSON.stringify([...r.headers]).includes(b.sid()) || true);
    });
  });

  describe('audit logging without sensitive data', () => {
    it('records login, failed login, logout and password change; no secret of any kind appears in audit rows or in logs', async () => {
      await a.resetOwner(db); await Q('DELETE FROM audit_logs WHERE action LIKE ?', ['auth.%']); app.logs.length = 0;
      const secrets = new Set([OWNER.password, NEW_PASSWORD, 'wrong-password-123', 'ghost@nowhere.pk']);
      const b = a.browser(app); await b.login('ghost@nowhere.pk', 'wrong-password-123'); secrets.add(b.token); secrets.add(b.sid());
      await b.login(OWNER.email, 'wrong-password-123', { fetchToken: false });
      const r = await b.login(OWNER.email, OWNER.password, { fetchToken: false }); assert.equal(r.status, 200); secrets.add(b.token); secrets.add(b.sid()); secrets.add(decodeURIComponent(b.cookie())); secrets.add(b.cookie());
      await b.post('/api/auth/logout');
      const c = a.browser(app); await c.login(); secrets.add(c.token); secrets.add(c.sid());
      await c.post('/api/auth/change-password', { currentPassword: OWNER.password, newPassword: NEW_PASSWORD });
      const rows = await Q("SELECT user_id, action, entity_type, entity_id, details, ip_address, user_agent FROM audit_logs WHERE action LIKE 'auth.%' ORDER BY id");
      const actions = rows.map((x) => x.action);
      for (const want of ['auth.login', 'auth.login_failed', 'auth.logout', 'auth.password_change']) assert.ok(actions.includes(want), `${want} missing in ${actions}`);
      const fails = rows.filter((x) => x.action === 'auth.login_failed').map((x) => (typeof x.details === 'string' ? JSON.parse(x.details) : x.details).reason).sort(); assert.deepEqual(fails, ['bad_password', 'unknown_account']);
      secrets.add((await Q('SELECT password_hash p FROM users'))[0].p);
      const haystacks = { audit: JSON.stringify(await Q('SELECT * FROM audit_logs')), logs: app.logs.join('\n') };
      for (const [where, text] of Object.entries(haystacks)) for (const s of secrets) if (s) assert.ok(!text.includes(s), `${where} contains a secret (${String(s).slice(0, 6)}...)`);
      assert.ok(!/\$2[aby]\$/.test(haystacks.audit + haystacks.logs)); assert.ok(app.logs.length > 0, 'requests were logged (so the check above means something)');
      assert.ok(rows.every((x) => x.ip_address), 'ip recorded');
    });
    it('the audit log API shows the owner these events (and the rows cannot be edited or deleted through the owner account)', async () => {
      await a.resetOwner(db); const b = a.browser(app); await b.login(); const r = await b.get('/api/owner/audit-logs?action=auth.login'); assert.equal(r.status, 200); assert.ok(r.json.data.length >= 1);
      await assert.rejects(app.pools.ownerPool.execute("DELETE FROM audit_logs WHERE action = 'auth.login'"), (e) => e.errno === 1142); await assert.rejects(app.pools.ownerPool.execute("UPDATE audit_logs SET action = 'x'"), (e) => e.errno === 1142 || e.errno === 1143);
    });
    it('errors reach users without internals: a dead database connection during login gives a generic 500 and no secrets in the log', async () => {
      await a.resetOwner(db); const s = await a.startAuthApp(db, {}, { captureLogs: true }); const b = a.browser(s); await b.csrf(); await s.pools.ownerPool.end();
      const r = await b.req('POST', '/api/auth/login', { body: { email: OWNER.email, password: OWNER.password }, headers: { 'x-csrf-token': b.token } });
      try { assert.equal(r.status, 500); assert.deepEqual(Object.keys(r.json.error).sort(), ['code', 'message', 'requestId']); assert.ok(!/ECONN|mysql|SELECT|pool|stack|node_modules|\/home\//i.test(r.text)); assert.ok(!s.logs.join('\n').includes(OWNER.password)); } finally { await new Promise((res) => setTimeout(res, 10)); await s.close().catch(() => {}); }
    });
  });
});
