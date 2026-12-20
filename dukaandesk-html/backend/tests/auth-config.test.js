'use strict';
// Phase 2C configuration tests (development vs production). Needs the npm packages (zod, dotenv) but no database.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig, ConfigError } = require('../src/config');

const ENV = { NODE_ENV: 'development', DB_NAME: 'dukaandesk', DB_PUBLIC_USER: 'pub', DB_PUBLIC_PASSWORD: 'x', DB_OWNER_USER: 'own', DB_OWNER_PASSWORD: 'y', SESSION_SECRET: 'a'.repeat(40) };
const PROD = { ...ENV, NODE_ENV: 'production', COOKIE_SECURE: 'true', TRUST_PROXY: '1', SESSION_COOKIE_NAME: '__Host-dd.sid', SESSION_SECRET: 'Zk3p9Qw7Lm2Xv8Rt5Yb1Nc6Hd4Jf0Gs9Ua2Ke7Wo3', DB_PUBLIC_PASSWORD: 'p-1b2c3d4e5f', DB_OWNER_PASSWORD: 'o-9z8y7x6w5v', CORS_ORIGINS: 'https://shop.pk' };

describe('authentication configuration', () => {
  it('development defaults: cost 12, 5 attempts, 15 minute lock, 30 minute rotation, strict cookies, not Secure', () => {
    const c = loadConfig(ENV); assert.deepEqual(c.auth, { hashCost: 12, maxAttempts: 5, lockMinutes: 15, rotateMs: 30 * 60_000 }); assert.equal(c.session.secure, false); assert.equal(c.session.sameSite, 'strict');
    assert.deepEqual([c.limits.loginIp, c.limits.loginEmail], [10, 10]);
  });
  it('values are range-checked', () => {
    for (const bad of [{ BCRYPT_COST: '9' }, { BCRYPT_COST: '16' }, { LOGIN_MAX_ATTEMPTS: '1' }, { LOGIN_LOCK_MINUTES: '0' }, { SESSION_ROTATE_MINUTES: '0' }, { BCRYPT_COST: 'abc' }]) assert.throws(() => loadConfig({ ...ENV, ...bad }), ConfigError, JSON.stringify(bad));
  });
  it('production: accepts the documented production profile (including the __Host- cookie name)', () => { const c = loadConfig(PROD); assert.equal(c.isProd, true); assert.equal(c.session.cookieName, '__Host-dd.sid'); assert.equal(c.session.secure, true); assert.equal(c.trustProxy, 1); });
  it('production: refuses a bcrypt cost below 12, insecure cookies and http origins', () => {
    assert.throws(() => loadConfig({ ...PROD, BCRYPT_COST: '10' }), /BCRYPT_COST/); assert.throws(() => loadConfig({ ...PROD, COOKIE_SECURE: 'false' }), /COOKIE_SECURE/); assert.throws(() => loadConfig({ ...PROD, CORS_ORIGINS: 'http://shop.pk' }), /https/);
  });
  it('the config object is frozen and error messages never contain secret values', () => {
    assert.ok(Object.isFrozen(loadConfig(PROD)));
    try { loadConfig({ ...PROD, SESSION_SECRET: 'tooShortSecret' }); assert.fail('x'); } catch (e) { assert.ok(!e.message.includes('tooShortSecret')); }
  });
  it('.env.example parses into a valid development configuration once the placeholders are filled', () => {
    const fs = require('node:fs'); const path = require('node:path'); const env = {};
    for (const l of fs.readFileSync(path.join(__dirname, '..', '.env.example'), 'utf8').split('\n')) { const m = l.match(/^([A-Z_]+)=([^#]*?)\s*(#.*)?$/); if (m) env[m[1]] = m[2]; }
    env.SESSION_SECRET = 'q'.repeat(40); const c = loadConfig(env); assert.equal(c.env, 'development'); assert.equal(c.auth.hashCost, 12);
  });
});
