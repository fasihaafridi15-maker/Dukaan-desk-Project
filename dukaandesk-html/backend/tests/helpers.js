'use strict';
// Test harness. SAFETY: every test database is named dukaandesk_test_<8 hex>, created with a plain CREATE DATABASE
// (fails if it exists) and dropped by name at the end. Temporary MySQL accounts are named ddt_*. Nothing else is touched.
//
// Connection to the MySQL ADMIN account used to create/drop the disposable database:
//   TEST_DB_ADMIN_USER (default root), TEST_DB_ADMIN_PASSWORD, TEST_DB_HOST (127.0.0.1), TEST_DB_PORT (3306), TEST_DB_SOCKET (optional)
const crypto = require('node:crypto');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const mysql = require('mysql2/promise');
const cookieSignature = require('cookie-signature');
const { loadConfig } = require('../src/config');
const { createPools } = require('../src/database/pool');
const { createApp } = require('../src/app');
const { runMigrations } = require('../src/database/migrate');
const { createLogger } = require('../src/utils/logger');

const PROJECT = path.resolve(__dirname, '..', '..');
const MIGRATIONS = path.join(PROJECT, 'database', 'migrations');
const hex = (n) => crypto.randomBytes(n).toString('hex');
const SAFE_DB = /^dukaandesk_test_[0-9a-f]{8}$/;
const SAFE_USER = /^ddt_(pub|own)_[0-9a-f]{8}$/;

function adminOptions() {
  const e = process.env;
  return { host: e.TEST_DB_HOST || '127.0.0.1', port: Number(e.TEST_DB_PORT || 3306), socketPath: e.TEST_DB_SOCKET || undefined, user: e.TEST_DB_ADMIN_USER || 'root', password: e.TEST_DB_ADMIN_PASSWORD || '' };
}
const userHost = () => process.env.TEST_DB_USER_HOST || 'localhost';

async function createTestDatabase({ migrate = true, accounts = true } = {}) {
  const name = `dukaandesk_test_${hex(4)}`;
  if (!SAFE_DB.test(name)) throw new Error('unsafe test database name');
  const admin = await mysql.createConnection({ ...adminOptions(), multipleStatements: false, dateStrings: true, decimalNumbers: true });
  await admin.query(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);   // no IF NOT EXISTS on purpose
  await admin.query("SET time_zone='+00:00'");
  await admin.query(`USE \`${name}\``);   // the admin connection works inside the disposable database only
  const db = { name, admin, pubUser: null, ownUser: null, pubPass: null, ownPass: null, closed: false };
  if (migrate) await runMigrations({ adminConfig: { ...adminOptions(), database: name }, migrationsDir: MIGRATIONS });
  if (migrate && accounts) {
    db.pubUser = `ddt_pub_${hex(4)}`; db.ownUser = `ddt_own_${hex(4)}`; db.pubPass = 'Pub-' + hex(12); db.ownPass = 'Own-' + hex(12);
    if (!SAFE_USER.test(db.pubUser) || !SAFE_USER.test(db.ownUser)) throw new Error('unsafe test user name');
    const a = adminOptions();
    const conn = a.socketPath ? `-S ${a.socketPath}` : `-h ${a.host} -P ${a.port}`;
    const r = spawnSync('bash', [path.join(PROJECT, 'database', 'security', 'setup-db-users.sh'), name, db.pubUser, db.ownUser, userHost()], {
      env: { ...process.env, MYSQL_CMD: `mysql -u ${a.user} ${conn}`, MYSQL_PWD: a.password, DD_PUBLIC_PASSWORD: db.pubPass, DD_OWNER_PASSWORD: db.ownPass }, encoding: 'utf8' });
    if (r.status !== 0) throw new Error('could not create test accounts: ' + (r.stderr || '').slice(0, 300));
  }
  return db;
}

async function dropTestDatabase(db) {
  if (!db || db.closed) return; db.closed = true;
  try {
    if (SAFE_DB.test(db.name)) await db.admin.query(`DROP DATABASE IF EXISTS \`${db.name}\``);
    for (const u of [db.pubUser, db.ownUser]) if (u && SAFE_USER.test(u)) await db.admin.query(`DROP USER IF EXISTS '${u}'@'${userHost()}'`);
  } finally { await db.admin.end().catch(() => {}); }
}

function testEnv(db, extra = {}) {
  const a = adminOptions();
  return {
    NODE_ENV: 'test', PORT: '3000', HOST: '127.0.0.1', DB_HOST: a.host, DB_PORT: String(a.port), DB_SOCKET: a.socketPath || '', DB_NAME: db.name,
    DB_PUBLIC_USER: db.pubUser, DB_PUBLIC_PASSWORD: db.pubPass, DB_OWNER_USER: db.ownUser, DB_OWNER_PASSWORD: db.ownPass,
    SESSION_SECRET: 'test-' + hex(32), SESSION_COOKIE_NAME: 'dd.sid', CORS_ORIGINS: 'http://localhost:5173', LOG_LEVEL: 'silent',
    RATE_LIMIT_GENERAL_PER_MIN: '100000', RATE_LIMIT_ORDERS_PER_HOUR: '100000', RATE_LIMIT_ORDER_LOOKUP_PER_15MIN: '100000', RATE_LIMIT_OWNER_PER_MIN: '100000', ...extra,
  };
}

async function startApp(db, extraEnv = {}) {
  const config = loadConfig(testEnv(db, extraEnv));
  const logger = createLogger(config.logLevel);
  const pools = createPools(config);
  const built = createApp({ config, pools, logger });
  const server = await new Promise((resolve) => { const s = built.app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  async function api(method, url, { body, cookie, headers = {}, raw } = {}) {
    const h = { ...headers };
    if (body !== undefined && !raw) h['content-type'] = h['content-type'] || 'application/json';
    if (cookie) h.cookie = cookie;
    const res = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : raw ? body : JSON.stringify(body), redirect: 'manual' });
    const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, headers: res.headers, json, text };
  }
  return {
    config, pools, base, api, registry: built.registry,
    async close() { await new Promise((r) => server.close(r)); built.closeSessionStore(); await pools.close(); },
  };
}

// Creates the owner row (a bcrypt-FORMAT placeholder, not a real password) and a signed session cookie for it.
// This stands in for the Phase 2C login: it writes the same session record a login will write.
const FAKE_BCRYPT = '$2b$12$' + 'a'.repeat(22) + 'b'.repeat(31);
async function createOwner(db, email = 'owner@test.pk') {
  const [r] = await db.admin.query('CALL sp_create_owner(?, ?, ?)', [email, FAKE_BCRYPT, 'Test Owner']);
  return r[0][0].user_id;
}
async function ownerCookie(db, app, ownerId, { authenticatedAt = Date.now(), csrf = hex(24), secret, expiresInSec = 3600, extra = {} } = {}) {
  const sid = hex(32);
  const data = { cookie: { originalMaxAge: 3600000, expires: new Date(Date.now() + 3600_000).toISOString(), secure: false, httpOnly: true, path: '/', sameSite: 'strict' }, ownerId, authenticatedAt, csrfToken: csrf, ...extra };
  await db.admin.query('INSERT INTO sessions (session_id, expires, data) VALUES (?, ?, ?)', [sid, Math.floor(Date.now() / 1000) + expiresInSec, JSON.stringify(data)]);
  const signed = cookieSignature.sign(sid, secret || app.config.session.secret);
  return { cookie: `${app.config.session.cookieName}=${encodeURIComponent('s:' + signed)}`, csrf, sid };
}

// owner request helper: valid session + CSRF header on every call
function ownerClient(app, session) {
  const call = (method, url, body, extraHeaders = {}) => app.api(method, url, { body, cookie: session.cookie, headers: { 'x-csrf-token': session.csrf, ...extraHeaders } });
  return { get: (u) => call('GET', u), post: (u, b) => call('POST', u, b === undefined ? undefined : b), patch: (u, b) => call('PATCH', u, b), put: (u, b) => call('PUT', u, b), del: (u) => call('DELETE', u), call };
}

module.exports = { testEnv, createTestDatabase, dropTestDatabase, startApp, createOwner, ownerCookie, ownerClient, adminOptions, MIGRATIONS, PROJECT, hex, FAKE_BCRYPT };

// Convenience: disposable database + demo data + running app (public and owner accounts).
async function setupSeededApp(extraEnv = {}, { seed = true } = {}) {
  const db = await createTestDatabase();
  if (seed) { const { loadPhase1 } = require('../seeds/phase1-data'); const { seedDemo } = require('../seeds/demo-seed'); await seedDemo({ conn: db.admin, data: loadPhase1(PROJECT) }); }
  const app = await startApp(db, extraEnv);
  return { db, app, async teardown() { await app.close(); await dropTestDatabase(db); } };
}
module.exports.setupSeededApp = setupSeededApp;

// Runs the Phase 2A read-only integrity checks; returns the list of problems (empty = healthy).
async function integrityProblems(db) {
  const fs = require('node:fs'); const { splitSql } = require('../src/database/sql-splitter');
  const sql = fs.readFileSync(path.join(PROJECT, 'database', 'checks', 'integrity-checks.sql'), 'utf8');
  const bad = [];
  for (const stmt of splitSql(sql)) { const [rows] = await db.admin.query(stmt); if (Array.isArray(rows) && rows.length) bad.push(rows); }
  return bad;
}
async function ownerSetup(extraEnv = {}, opts) {
  const ctx = await setupSeededApp(extraEnv, opts);
  const ownerId = await createOwner(ctx.db);
  const session = await ownerCookie(ctx.db, ctx.app, ownerId);
  const o = ownerClient(ctx.app, session);
  const q = async (sql, p) => (await ctx.db.admin.query(sql, p))[0];
  return { ...ctx, ownerId, session, o, q };
}
Object.assign(module.exports, { integrityProblems, ownerSetup });
