'use strict';
// Production configuration exercised over REAL TLS (a throw-away self-signed certificate made with the openssl command line,
// deleted afterwards) and through the reverse-proxy assumption (TLS ends at the proxy, X-Forwarded-Proto tells Node).
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const h = require('./helpers');
const a = require('./auth-helpers');
const { OWNER } = a;

const PROD = { NODE_ENV: 'production', COOKIE_SECURE: 'true', SESSION_COOKIE_NAME: '__Host-dd.sid', CORS_ORIGINS: 'https://shop.example.pk', BCRYPT_COST: '12', SESSION_SECRET: h.hex(32), LOG_LEVEL: 'silent' };

describe('production configuration over HTTPS', () => {
  let db, dir, tls;
  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddtls-'));
    const r = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'c.pem'), '-days', '1', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { encoding: 'utf8' });
    assert.equal(r.status, 0, 'the openssl command line tool is required for this test: ' + (r.stderr || r.error));
    tls = { key: fs.readFileSync(path.join(dir, 'k.pem')), cert: fs.readFileSync(path.join(dir, 'c.pem')) };
    db = await h.createTestDatabase();
    await a.admin(db, 12).create(OWNER);
  });
  after(async () => { await h.dropTestDatabase(db); if (dir) fs.rmSync(dir, { recursive: true, force: true }); });

  it('direct TLS (TRUST_PROXY=0): login works, cookie is __Host- + Secure + HttpOnly, HSTS and security headers present, owner API usable', async () => {
    const s = await a.startAuthApp(db, { ...PROD, TRUST_PROXY: '0' }, { tls });
    try {
      assert.ok(s.base.startsWith('https://')); const b = a.browser(s, { origin: s.base });
      const r = await b.login(); assert.equal(r.status, 200);
      const sc = r.setCookies.find((c) => c.startsWith('__Host-dd.sid=')); assert.ok(/;\s*Secure/i.test(sc) && /HttpOnly/i.test(sc) && /SameSite=Strict/i.test(sc) && /Path=\//i.test(sc) && !/Domain=/i.test(sc), sc);
      assert.equal((await b.get(a.OWNER_SETTINGS)).status, 200); assert.equal((await b.patch(a.OWNER_SETTINGS, { city: 'Hyderabad, Sindh' })).status, 200);
      const g = (n) => r.headers.get(n); assert.match(g('strict-transport-security'), /max-age=\d+/); assert.equal(g('x-content-type-options'), 'nosniff'); assert.match(g('cache-control'), /no-store/); assert.equal(g('x-powered-by'), null);
      assert.equal((await b.post('/api/auth/logout')).status, 200);
    } finally { await s.close(); }
  });
  it('production over plain http is refused at login (HTTPS_REQUIRED or no usable session): a Secure cookie is never "sort of" issued', async () => {
    const s = await a.startAuthApp(db, { ...PROD, TRUST_PROXY: '0' });
    try { const b = a.browser(s); const r = await b.login(); assert.notEqual(r.status, 200); assert.equal(r.setCookies.filter((c) => c.startsWith('__Host-dd.sid=') && !/Max-Age=0|1970/i.test(c)).length, 0); assert.equal((await b.get(a.OWNER_SETTINGS)).status, 401); } finally { await s.close(); }
  });
  it('reverse proxy (TRUST_PROXY=1): X-Forwarded-Proto: https makes login work; without it, or when spoofed with TRUST_PROXY=0, it does not', async () => {
    const proxied = await a.startAuthApp(db, { ...PROD, TRUST_PROXY: '1' });
    try {
      const good = a.browser(proxied, { 'x-forwarded-proto': 'https', origin: 'https://shop.example.pk' }); const r = await good.login(); assert.equal(r.status, 200); assert.ok(/;\s*Secure/i.test(r.setCookies.find((c) => c.startsWith('__Host-dd.sid='))));
      assert.equal((await good.get(a.OWNER_SETTINGS)).status, 200);
      const plain = a.browser(proxied); assert.notEqual((await plain.login()).status, 200);
    } finally { await proxied.close(); }
    const direct = await a.startAuthApp(db, { ...PROD, TRUST_PROXY: '0' });
    try { const spoof = a.browser(direct, { 'x-forwarded-proto': 'https' }); assert.notEqual((await spoof.login()).status, 200); } finally { await direct.close(); }
  });
  it('production CORS: only the configured https origin may send credentialed requests', async () => {
    const s = await a.startAuthApp(db, { ...PROD, TRUST_PROXY: '1' });
    try {
      const ok = await s.api('GET', '/api/auth/csrf', { headers: { origin: 'https://shop.example.pk', 'x-forwarded-proto': 'https' } }); assert.equal(ok.headers.get('access-control-allow-origin'), 'https://shop.example.pk'); assert.equal(ok.headers.get('access-control-allow-credentials'), 'true');
      for (const o of ['http://shop.example.pk', 'https://evil.example', 'null']) { const r = await s.api('GET', '/api/auth/csrf', { headers: { origin: o, 'x-forwarded-proto': 'https' } }); assert.equal(r.headers.get('access-control-allow-origin'), null, o); }
    } finally { await s.close(); }
  });
});
