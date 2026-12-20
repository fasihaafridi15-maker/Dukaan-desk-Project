'use strict';
// Helpers for the Phase 2C integration tests. They sit beside (and reuse) the Phase 2B helpers; nothing in helpers.js was changed.
const { Writable } = require('node:stream');
const h = require('./helpers');
const { loadConfig } = require('../src/config');
const { createPools } = require('../src/database/pool');
const { createApp } = require('../src/app');
const { createLogger } = require('../src/utils/logger');
const { ownerAdmin } = require('../src/services/owner-admin');
const { createPasswordService } = require('../src/services/passwords');

const OWNER = { email: 'owner@shop.pk', displayName: 'Shop Owner', password: 'Tr1cky-Horse-Battery-77' };
const NEW_PASSWORD = 'Another-Good-Pass-91';
// Test cost 10 is the lowest the database accepts (ck_users_password_hash_bcrypt); production uses 12 or more.
const AUTH_ENV = { BCRYPT_COST: '10', RATE_LIMIT_LOGIN_IP_PER_15MIN: '100000', RATE_LIMIT_LOGIN_EMAIL_PER_15MIN: '100000', RATE_LIMIT_CSRF_PER_15MIN: '100000', RATE_LIMIT_PASSWORD_CHANGE_PER_HOUR: '100000' };

const admin = (db, cost = 10) => ownerAdmin({ conn: db.admin, passwords: createPasswordService({ cost }) });
const createRealOwner = (db, o = OWNER) => admin(db).create(o);
// Back to a known state: owner active, unlocked, OWNER.password, no sessions.
async function resetOwner(db) {
  await db.admin.query('UPDATE users SET is_active = 1, failed_login_attempts = 0, locked_until = NULL');
  await admin(db).resetPassword({ email: OWNER.email, password: OWNER.password });
  await db.admin.query('DELETE FROM sessions');
}

function logSink() { const lines = []; const stream = new Writable({ write(chunk, enc, cb) { lines.push(chunk.toString()); cb(); } }); return { stream, lines }; }

// Same as helpers.startApp, with auth-friendly defaults, an optional captured log, and an optional https server.
async function startAuthApp(db, extraEnv = {}, { captureLogs = false, tls } = {}) {
  const config = loadConfig(h.testEnv(db, { ...AUTH_ENV, ...extraEnv }));
  const sink = captureLogs ? logSink() : null;
  const logger = sink ? createLogger('info', sink.stream) : createLogger('silent');
  const pools = createPools(config);
  const built = createApp({ config, pools, logger });
  const mod = require(tls ? 'node:https' : 'node:http');
  const server = await new Promise((resolve) => { const sv = tls ? mod.createServer(tls, built.app) : mod.createServer(built.app); sv.listen(0, '127.0.0.1', () => resolve(sv)); });
  const port = server.address().port;
  const base = `${tls ? 'https' : 'http'}://127.0.0.1:${port}`;
  // One requester for http and https (https trusts only the test certificate). Returns a fetch-like Headers object.
  function api(method, url, { body, cookie, headers = {}, raw } = {}) {
    const hd = { ...headers };
    if (body !== undefined && !raw) hd['content-type'] = hd['content-type'] || 'application/json';
    if (cookie) hd.cookie = cookie;
    const payload = body === undefined ? undefined : raw ? body : JSON.stringify(body);
    if (payload !== undefined) hd['content-length'] = Buffer.byteLength(payload);
    return new Promise((resolve, reject) => {
      const req = mod.request({ host: '127.0.0.1', port, path: url, method, headers: hd, agent: false, ...(tls ? { ca: tls.cert } : {}) }, (res) => {
        const chunks = []; res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8'); let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
          const headersObj = new Headers();
          for (const [k, v] of Object.entries(res.headers)) { if (Array.isArray(v)) v.forEach((x) => headersObj.append(k, x)); else headersObj.append(k, v); }
          resolve({ status: res.statusCode, headers: headersObj, json, text });
        });
      });
      req.on('error', reject); if (payload !== undefined) req.write(payload); req.end();
    });
  }
  return { config, pools, base, api, registry: built.registry, logs: sink ? sink.lines : [], port,
    async close() { await new Promise((r) => server.close(r)); built.closeSessionStore(); await pools.close(); } };
}

const sidOf = (cookieValue) => decodeURIComponent(cookieValue).replace(/^s:/, '').split('.')[0];

// A tiny "browser": keeps cookies, remembers the CSRF token the server last gave it.
function browser(app, defaultHeaders = {}) {
  const jar = new Map();
  const b = {
    token: null, last: null, jar,
    cookieHeader: () => [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
    cookie: (name = app.config.session.cookieName) => jar.get(name),
    sid: () => (b.cookie() ? sidOf(b.cookie()) : null),
    async req(method, url, { body, headers = {}, raw } = {}) {
      const r = await app.api(method, url, { body, raw, headers: { ...defaultHeaders, ...headers }, cookie: b.cookieHeader() || undefined });
      r.setCookies = r.headers.getSetCookie();
      for (const sc of r.setCookies) {
        const pair = sc.split(';')[0]; const i = pair.indexOf('='); const name = pair.slice(0, i).trim(); const val = pair.slice(i + 1).trim();
        if (val === '' || /Expires=Thu, 01 Jan 1970/i.test(sc) || /Max-Age=0/i.test(sc)) jar.delete(name); else jar.set(name, val);
      }
      b.last = r; return r;
    },
    async csrf() { const r = await b.req('GET', '/api/auth/csrf'); if (r.json && r.json.data) b.token = r.json.data.csrfToken; return r; },
    async login(email = OWNER.email, password = OWNER.password, { fetchToken = true, headers = {} } = {}) {
      if (fetchToken) await b.csrf();
      const r = await b.req('POST', '/api/auth/login', { body: { email, password }, headers: { 'x-csrf-token': b.token || '', ...headers } });
      if (r.status === 200) b.token = r.json.data.csrfToken; return r;
    },
    // owner request with the CSRF header
    call: (method, url, body, headers = {}) => b.req(method, url, { body, headers: { 'x-csrf-token': b.token || '', ...headers } }),
    get: (url) => b.req('GET', url),
    post: (url, body) => b.call('POST', url, body), patch: (url, body) => b.call('PATCH', url, body),
  };
  return b;
}
const fill = (p) => p.replace(/:[A-Za-z]+/g, '1');
const OWNER_SETTINGS = '/api/owner/settings';
const bodyless = (m) => ['GET', 'DELETE'].includes(m);

module.exports = { OWNER, NEW_PASSWORD, AUTH_ENV, admin, createRealOwner, resetOwner, startAuthApp, browser, sidOf, fill, OWNER_SETTINGS, bodyless, logSink };
