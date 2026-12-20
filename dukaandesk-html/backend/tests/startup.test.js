'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const h = require('./helpers');
const { loadConfig } = require('../src/config');
const { createPools } = require('../src/database/pool');
const { startupCheck } = require('../src/database/startup-check');

const SERVER = path.resolve(__dirname, '..', 'src', 'server.js');
function runServer(env, { wait = 8000, hit } = {}) {
  return new Promise((resolve) => {
    const port = 20000 + Math.floor(Math.random() * 20000);
    const child = spawn(process.execPath, [SERVER], { env: { PATH: process.env.PATH, ...env, PORT: String(port), HOST: '127.0.0.1', LOG_LEVEL: 'info' }, cwd: path.resolve(__dirname, '..') });
    let out = ''; let probed = false; let done = false;
    const finish = (extra) => { if (done) return; done = true; clearTimeout(timer); resolve({ code: child.exitCode, out, ...extra }); };
    const onData = async (d) => {
      out += d.toString();
      if (!probed && /listening/.test(out) && hit) { probed = true; const r = await hit(port); child.kill('SIGTERM'); child.on('exit', (code) => finish({ code, probe: r })); }
    };
    child.stdout.on('data', onData); child.stderr.on('data', onData);
    child.on('exit', (code) => { if (!hit || !probed) finish({ code }); });
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish({ code: null, timeout: true }); }, wait);
  });
}

describe('server startup (real process)', () => {
  let db; before(async () => { db = await h.createTestDatabase(); }); after(async () => { await h.dropTestDatabase(db); });

  it('startupCheck reports a healthy database as problem-free', async () => {
    const pools = createPools(loadConfig(h.testEnv(db)));
    try { assert.deepEqual(await startupCheck({ ...pools, config: loadConfig(h.testEnv(db)) }), []); } finally { await pools.close(); }
  });

  it('boots, answers /api/health, keeps owner routes closed, and shuts down cleanly', async () => {
    const r = await runServer(h.testEnv(db), { hit: async (port) => {
      const health = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
      const owner = await fetch(`http://127.0.0.1:${port}/api/owner/settings`);
      const shop = await (await fetch(`http://127.0.0.1:${port}/api/public/shop`)).json();
      return { health, ownerStatus: owner.status, shop: shop.data.name };
    } });
    assert.deepEqual(r.probe.health, { status: 'ok' }); assert.equal(r.probe.ownerStatus, 401); assert.equal(r.probe.shop, 'Al-Noor Collection');
    assert.equal(r.code, 0);
    assert.ok(!r.out.includes(db.ownPass) && !r.out.includes(db.pubPass), 'database passwords must never appear in logs');
  });

  it('refuses to start with the MySQL root account', async () => {
    const r = await runServer({ ...h.testEnv(db), DB_OWNER_USER: 'root' });
    assert.equal(r.code, 1); assert.match(r.out, /root/);
  });

  it('refuses to start with a weak production configuration', async () => {
    const r = await runServer({ ...h.testEnv(db), NODE_ENV: 'production', COOKIE_SECURE: 'false' });
    assert.equal(r.code, 1); assert.match(r.out, /COOKIE_SECURE/);
  });

  it('refuses to start when database settings are missing, without printing secrets', async () => {
    const r = await runServer({ NODE_ENV: 'development', SESSION_SECRET: 'x'.repeat(40) });
    assert.equal(r.code, 1); assert.match(r.out, /DB_NAME/); assert.ok(!r.out.includes('x'.repeat(40)));
  });

  it('refuses to start when the database cannot be reached with the given account', async () => {
    const r = await runServer({ ...h.testEnv(db), DB_OWNER_PASSWORD: 'definitely-wrong-password' });
    assert.equal(r.code, 1); assert.ok(!r.out.includes('definitely-wrong-password'));
  });

  it('refuses to start while migrations are pending or an applied one was changed', async () => {
    const cfg = loadConfig(h.testEnv(db));
    await db.admin.query("DELETE FROM schema_migrations WHERE version='010_public_and_reporting_views'");
    let r = await runServer(h.testEnv(db)); assert.equal(r.code, 1); assert.match(r.out, /Pending database migrations: 010_public_and_reporting_views/);
    await db.admin.query("INSERT INTO schema_migrations (version, checksum) VALUES ('010_public_and_reporting_views', ?)", ['0'.repeat(64)]);
    r = await runServer(h.testEnv(db)); assert.equal(r.code, 1); assert.match(r.out, /differs from what was applied/);
    assert.ok(cfg);
  });
});
