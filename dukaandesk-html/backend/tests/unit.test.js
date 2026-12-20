'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig, ConfigError } = require('../src/config');
const { splitSql } = require('../src/database/sql-splitter');
const { normalizePhone, maskPhone } = require('../src/utils/phone');
const { isValidDateString, pkRangeToUtc, pkToday, toIso } = require('../src/utils/dates');
const { escapeLike, pageClause } = require('../src/utils/sql');
const { fromDbError } = require('../src/utils/errors');
const v = require('../src/validators/public.validators');
const { safePath } = require('../src/utils/safePath');

const ENV = { NODE_ENV: 'development', DB_NAME: 'dukaandesk', DB_PUBLIC_USER: 'pub', DB_PUBLIC_PASSWORD: 'x', DB_OWNER_USER: 'own', DB_OWNER_PASSWORD: 'y', SESSION_SECRET: 'a'.repeat(40) };
const PROD = { ...ENV, NODE_ENV: 'production', COOKIE_SECURE: 'true', SESSION_SECRET: 'Zk3p9Qw7Lm2Xv8Rt5Yb1Nc6Hd4Jf0Gs9Ua2Ke7Wo3', DB_PUBLIC_PASSWORD: 'p-1b2c3d4e5f', DB_OWNER_PASSWORD: 'o-9z8y7x6w5v' };

describe('configuration safety', () => {
  it('accepts a valid development config', () => { const c = loadConfig(ENV); assert.equal(c.port, 3000); assert.equal(c.session.sameSite, 'strict'); });
  it('refuses a short session secret', () => assert.throws(() => loadConfig({ ...ENV, SESSION_SECRET: 'short' }), ConfigError));
  it('refuses missing database settings', () => assert.throws(() => loadConfig({ NODE_ENV: 'development' }), ConfigError));
  it('refuses the MySQL root account for the running app', () => {
    assert.throws(() => loadConfig({ ...ENV, DB_OWNER_USER: 'root' }), /root/);
    assert.throws(() => loadConfig({ ...ENV, DB_PUBLIC_USER: 'ROOT' }), /root/);
  });
  it('refuses using one account for both public and owner access', () => assert.throws(() => loadConfig({ ...ENV, DB_OWNER_USER: 'pub' }), /different/));
  it('refuses wildcard and malformed CORS origins', () => {
    assert.throws(() => loadConfig({ ...ENV, CORS_ORIGINS: '*' }), /wildcard/);
    assert.throws(() => loadConfig({ ...ENV, CORS_ORIGINS: 'https://*.example.pk' }), /wildcard/);
    assert.throws(() => loadConfig({ ...ENV, CORS_ORIGINS: 'https://example.pk/path' }), /bare origins/);
  });
  it('accepts exact origins', () => assert.deepEqual(loadConfig({ ...ENV, CORS_ORIGINS: 'https://a.pk, http://localhost:5173' }).corsOrigins, ['https://a.pk', 'http://localhost:5173']));
  it('production: accepts a strong config', () => assert.equal(loadConfig(PROD).isProd, true));
  it('production: requires secure cookies', () => assert.throws(() => loadConfig({ ...PROD, COOKIE_SECURE: 'false' }), /COOKIE_SECURE/));
  it('production: refuses placeholder secrets and passwords', () => {
    assert.throws(() => loadConfig({ ...PROD, SESSION_SECRET: 'replace-with-a-long-random-string-at-least-32-chars' }), /placeholder/);
    assert.throws(() => loadConfig({ ...PROD, DB_OWNER_PASSWORD: 'change-me-owner-password' }), /placeholders/);
  });
  it('production: refuses http CORS origins', () => assert.throws(() => loadConfig({ ...PROD, CORS_ORIGINS: 'http://shop.pk' }), /https/));
  it('config error messages never contain secret values', () => {
    try { loadConfig({ ...ENV, SESSION_SECRET: 'tooShortSecretValue123' }); assert.fail('should throw'); } catch (e) { assert.ok(!e.message.includes('tooShortSecretValue123')); }
  });
});

describe('SQL file splitter', () => {
  it('handles DELIMITER blocks, strings with semicolons and comments', () => {
    const out = splitSql("DELIMITER $$\nCREATE TRIGGER t BEFORE DELETE ON x FOR EACH ROW BEGIN SELECT 'a;b'; END$$\nDELIMITER ;\nSELECT 1; -- c;d\nSELECT 2;");
    assert.equal(out.length, 3); assert.match(out[0], /^CREATE TRIGGER/); assert.ok(out[0].includes("'a;b'"));
  });
  it('keeps escaped quotes inside strings', () => assert.equal(splitSql("SELECT 'it''s; fine'; SELECT \"a\\\"b;c\";").length, 2));
  it('ignores comment-only chunks', () => assert.deepEqual(splitSql('-- just a comment\n/* block */\n'), []));
  it('throws on unterminated strings', () => assert.throws(() => splitSql("SELECT 'oops;")));
});

describe('input helpers', () => {
  it('normalises Pakistani mobile numbers', () => {
    for (const x of ['0321-4455667', '03214455667', '+92 321 4455667', '923214455667', ' 0321 445 5667 ']) assert.equal(normalizePhone(x), '03214455667');
    for (const x of ['0421-4455667', '321445566', '', null, 'abc', '0321-44556678']) assert.equal(normalizePhone(x), null);
  });
  it('masks phones', () => assert.equal(maskPhone('03214455667'), '0321****667'));
  it('validates calendar dates', () => { assert.ok(isValidDateString('2026-02-28')); for (const x of ['2026-02-30', '2026-13-01', '26-01-01', "2026-01-01'; DROP", '']) assert.ok(!isValidDateString(x)); });
  it('converts Pakistan dates to UTC bounds (UTC+5)', () => assert.deepEqual(pkRangeToUtc('2026-12-10', '2026-12-10'), { start: '2026-12-09 19:00:00', end: '2026-12-10 19:00:00' }));
  it('pkToday uses Pakistan time', () => assert.equal(pkToday(new Date('2026-12-10T20:00:00Z')), '2026-12-11'));
  it('toIso converts MySQL UTC strings', () => { assert.equal(toIso('2026-12-10 07:05:00'), '2026-12-10T07:05:00Z'); assert.equal(toIso(null), null); });
  it('escapes LIKE wildcards', () => assert.equal(escapeLike('50%_off\\'), '50\\%\\_off\\\\'));
  it('pageClause accepts only small positive integers', () => { assert.equal(pageClause(2, 20), ' LIMIT 20 OFFSET 20'); for (const [p, l] of [[0, 10], [1, 0], [1, 101], [1.5, 10], ['1; DROP', 10]]) assert.throws(() => pageClause(p, l)); });
});

describe('database error mapping', () => {
  it('maps business-rule codes to safe HTTP errors', () => {
    assert.equal(fromDbError({ errno: 51004, sqlMessage: 'Not enough stock for one or more items' }).status, 409);
    assert.equal(fromDbError({ errno: 51003, sqlMessage: 'This order status change is not allowed' }).code, 'STATUS_NOT_ALLOWED');
    assert.equal(fromDbError({ errno: 1062, sqlMessage: "Duplicate entry 'secret@x' for key 'uq'" }).message.includes('secret'), false);
    assert.equal(fromDbError({ errno: 51031, sqlMessage: 'Orders cannot be deleted; cancel them instead' }).message, 'This change is not allowed by the shop data rules');
    for (const n of [1216, 1217, 1451, 1452]) assert.equal(fromDbError({ errno: n, sqlMessage: 'Cannot add or update a child row: a foreign key constraint fails (`db`.`t`)' }).code, 'RELATED_RECORD', String(n));
    assert.equal(fromDbError({ errno: 2002 }), null);
  });
});

describe('request schemas reject manipulation', () => {
  const ok = { customer: { name: 'Ayesha Khan', phone: '0321-4455667', city: 'Karachi', address: 'Block 7, Gulshan' }, items: [{ productId: 1, quantity: 2 }] };
  it('accepts a valid order and normalises the phone', () => { const r = v.createOrder.body.safeParse(ok); assert.ok(r.success); assert.equal(r.data.customer.phone, '03214455667'); });
  const bad = {
    'client price': { ...ok, items: [{ productId: 1, quantity: 1, price: 1 }] }, 'client total': { ...ok, total: 1 }, 'client status': { ...ok, status: 'completed' },
    'extra customer field': { ...ok, customer: { ...ok.customer, isAdmin: true } }, 'zero qty': { ...ok, items: [{ productId: 1, quantity: 0 }] },
    'fraction qty': { ...ok, items: [{ productId: 1, quantity: 1.5 }] }, 'string qty': { ...ok, items: [{ productId: 1, quantity: '2' }] },
    'no items': { ...ok, items: [] }, 'too many items': { ...ok, items: Array.from({ length: 51 }, (_, i) => ({ productId: i + 1, quantity: 1 })) },
    'bad phone': { ...ok, customer: { ...ok.customer, phone: '12345' } }, 'control char': { ...ok, customer: { ...ok.customer, address: 'Block 7\u0000, Gulshan' } },
    'huge qty': { ...ok, items: [{ productId: 1, quantity: 1e9 }] }, 'array body': [ok],
  };
  for (const [name, body] of Object.entries(bad)) it(`rejects: ${name}`, () => assert.equal(v.createOrder.body.safeParse(body).success, false));
});

describe('log path masking', () => {
  it('hides order tokens and anything token-like, keeps ordinary paths', () => {
    const t = 'a'.repeat(32);
    assert.equal(safePath(`/api/public/orders/${t}`), '/api/public/orders/:token'); assert.equal(safePath('/api/public/orders/DD-1043?x=1'), '/api/public/orders/:token');
    assert.equal(safePath(`/api/anything/${t}/x`), '/api/anything/:token/x'); assert.equal(safePath('/api/owner/orders/12?q=0300'), '/api/owner/orders/12'); assert.equal(safePath('/api/public/orders'), '/api/public/orders');
  });
});
