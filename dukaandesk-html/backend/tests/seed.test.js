'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const h = require('./helpers');
const { loadPhase1 } = require('../seeds/phase1-data');
const { seedDemo } = require('../seeds/demo-seed');
const { splitSql } = require('../src/database/sql-splitter');

const q = async (db, sql, p) => (await db.admin.query(sql, p))[0];
const data = () => loadPhase1(h.PROJECT);
const counts = async (db) => (await q(db, `SELECT (SELECT COUNT(*) FROM products) products,(SELECT COUNT(*) FROM customers) customers,(SELECT COUNT(*) FROM suppliers) suppliers,(SELECT COUNT(*) FROM purchases) purchases,
  (SELECT COUNT(*) FROM orders) orders,(SELECT COUNT(*) FROM sales) sales,(SELECT COUNT(*) FROM expenses) expenses,(SELECT COUNT(*) FROM inventory_movements) movements,(SELECT COUNT(*) FROM users) users`))[0];
async function integrity(db) {
  const sql = fs.readFileSync(path.join(h.PROJECT, 'database', 'checks', 'integrity-checks.sql'), 'utf8');
  const bad = [];
  for (const stmt of splitSql(sql)) { const [rows] = await db.admin.query(stmt); if (Array.isArray(rows) && rows.length) bad.push(rows); }
  return bad;
}

describe('demo seed', () => {
  let db; let result; let p1;
  before(async () => { db = await h.createTestDatabase({ accounts: false }); p1 = data(); result = await seedDemo({ conn: db.admin, data: p1 }); });
  after(async () => { await h.dropTestDatabase(db); });

  it('loads the expected quantities', async () => {
    assert.deepEqual(await counts(db), { products: 62, customers: 6, suppliers: 4, purchases: 3, orders: 14, sales: 12, expenses: 9, movements: result.movements, users: 0 });
    assert.equal((await q(db, 'SELECT COUNT(*) c FROM categories'))[0].c, 7);
    assert.equal((await q(db, 'SELECT COUNT(*) c FROM inventory'))[0].c, 62);
  });

  it('keeps every Phase 1 product exactly: name, SKU, price, cost, category, status, reorder level, image paths', async () => {
    for (const p of p1.products) {
      const [r] = await q(db, `SELECT p.name, p.sku, p.price, p.cost, p.status, c.name category, i.reorder_level FROM products p JOIN categories c ON c.id=p.category_id JOIN inventory i ON i.product_id=p.id WHERE p.sku=?`, [p.sku]);
      assert.ok(r, p.sku);
      assert.deepEqual([r.name, r.price, r.cost, r.category, r.status, r.reorder_level], [p.name, p.price, p.cost, p.category, p.status.toLowerCase(), p.reorderAt], p.sku);
      const imgs = (await q(db, 'SELECT path FROM product_images WHERE product_id=(SELECT id FROM products WHERE sku=?) ORDER BY sort_order', [p.sku])).map((x) => x.path);
      assert.deepEqual(imgs, p.images && p.images.length ? p.images : [p.image], p.sku);
      for (const im of imgs) assert.ok(fs.existsSync(path.join(h.PROJECT, im)), `image file exists: ${im}`);
    }
  });

  it('ends with exactly the Phase 1 stock for every product, and the ledger agrees', async () => {
    for (const p of p1.products) assert.equal((await q(db, 'SELECT i.quantity q FROM inventory i JOIN products p ON p.id=i.product_id WHERE p.sku=?', [p.sku]))[0].q, p.stock, p.sku);
    assert.equal((await q(db, 'SELECT SUM(quantity) s FROM inventory'))[0].s, p1.products.reduce((a, p) => a + p.stock, 0));
    assert.deepEqual(await integrity(db), [], 'Phase 2A integrity checks must return nothing');
    assert.equal((await q(db, "SELECT COUNT(*) c FROM inventory_movements WHERE quantity_after < 0"))[0].c, 0);
  });

  it('orders keep Phase 1 numbers and statuses, with prices and the real delivery rule applied', async () => {
    const rows = await q(db, 'SELECT order_number, status, subtotal, delivery_fee, total, public_token FROM orders ORDER BY order_number');
    assert.deepEqual(rows.map((r) => r.order_number), p1.orders.map((o) => o.id).sort());
    for (const o of p1.orders) {
      const r = rows.find((x) => x.order_number === o.id); assert.equal(r.status, o.status.toLowerCase());
      const sub = o.items.reduce((a, i) => a + i.qty * p1.products.find((p) => p.id === i.productId).price, 0);
      assert.equal(r.subtotal, sub); assert.equal(r.delivery_fee, sub >= 5000 ? 0 : 250); assert.equal(r.total, sub + (sub >= 5000 ? 0 : 250));
    }
    assert.equal(new Set(rows.map((r) => r.public_token)).size, 14, 'tokens are unique');
    assert.ok(rows.every((r) => /^[0-9a-f]{32}$/.test(r.public_token)));
  });

  it('cancelled orders returned their stock; sales and purchases are on record', async () => {
    for (const o of p1.orders.filter((x) => x.status === 'Cancelled')) {
      const net = (await q(db, "SELECT COALESCE(SUM(change_qty),0) n FROM inventory_movements WHERE order_id=(SELECT id FROM orders WHERE order_number=?)", [o.id]))[0].n; assert.equal(net, 0, o.id);
    }
    assert.deepEqual((await q(db, 'SELECT sale_number FROM sales ORDER BY sale_number')).map((x) => x.sale_number), p1.sales.map((s) => s.id).sort());
    assert.deepEqual(await q(db, 'SELECT po_number, total FROM purchases ORDER BY po_number'), p1.purchases.map((p) => ({ po_number: p.id, total: p.total })).sort((a, b) => a.po_number.localeCompare(b.po_number)));
  });

  it('every purchase has exactly one linked stock-purchase expense of the same amount (including PO-102)', async () => {
    const rows = await q(db, 'SELECT p.po_number, p.total, e.amount, c.is_stock_purchase sp FROM purchases p JOIN expenses e ON e.purchase_id=p.id JOIN expense_categories c ON c.id=e.category_id ORDER BY 1');
    assert.equal(rows.length, 3); for (const r of rows) { assert.equal(r.total, r.amount); assert.equal(r.sp, 1); }
    assert.ok(rows.some((r) => r.po_number === 'PO-102'));
    assert.equal((await q(db, "SELECT COUNT(*) c FROM expenses e JOIN expense_categories c ON c.id=e.category_id WHERE c.is_stock_purchase=1 AND e.purchase_id IS NULL"))[0].c, 0, 'no unlinked stock-purchase expense (no double counting)');
  });

  it('creates NO owner account, session, token of anyone, or credential', async () => {
    assert.equal((await q(db, 'SELECT COUNT(*) c FROM users'))[0].c, 0);
    assert.equal((await q(db, 'SELECT COUNT(*) c FROM sessions'))[0].c, 0);
    assert.equal((await q(db, 'SELECT COUNT(*) c FROM audit_logs'))[0].c, 0);
    const src = fs.readFileSync(path.join(__dirname, '..', 'seeds', 'demo-seed.js'), 'utf8') + fs.readFileSync(path.join(__dirname, '..', 'seeds', 'phase1-data.js'), 'utf8');
    assert.ok(!/INSERT INTO users|bcrypt|password_hash/i.test(src.replace(/\/\/.*$/gm, '')), 'seed code must not create users');
  });

  it('counters sit at the highest number used', async () => {
    assert.deepEqual(await q(db, 'SELECT name, last_number FROM sequences ORDER BY name'), [{ name: 'order', last_number: 1042 }, { name: 'purchase', last_number: 104 }, { name: 'sale', last_number: 310 }]);
  });

  it('refuses to run a second time and creates no duplicates', async () => {
    const before = await counts(db);
    await assert.rejects(seedDemo({ conn: db.admin, data: data() }), /already has data/);
    assert.deepEqual(await counts(db), before);
  });
});

describe('demo seed safety', () => {
  it('is all-or-nothing: a failure leaves the database empty', async () => {
    const db = await h.createTestDatabase({ accounts: false });
    try {
      const d = data(); d.products[d.products.length - 1].category = 'Not A Category';
      await assert.rejects(seedDemo({ conn: db.admin, data: d }), /Unknown category/);
      assert.deepEqual(await counts(db), { products: 0, customers: 0, suppliers: 0, purchases: 0, orders: 0, sales: 0, expenses: 0, movements: 0, users: 0 });
    } finally { await h.dropTestDatabase(db); }
  });

  it('the command-line script refuses in production and without --yes, and never touches the database', async () => {
    const db = await h.createTestDatabase({ accounts: false });
    try {
      const a = h.adminOptions();
      const env = { PATH: process.env.PATH, DB_HOST: a.host, DB_PORT: String(a.port), DB_SOCKET: a.socketPath || '', DB_NAME: db.name, DB_ADMIN_USER: a.user, DB_ADMIN_PASSWORD: a.password };
      const script = path.join(__dirname, '..', 'scripts', 'seed-demo.js');
      let r = spawnSync(process.execPath, [script, '--yes'], { env: { ...env, NODE_ENV: 'production' }, encoding: 'utf8' });
      assert.equal(r.status, 1); assert.match(r.stderr, /production/);
      r = spawnSync(process.execPath, [script], { env, encoding: 'utf8' });
      assert.equal(r.status, 1); assert.match(r.stderr, /--yes/);
      assert.equal((await counts(db)).products, 0);
      r = spawnSync(process.execPath, [script, '--yes'], { env, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /No owner account was created/);
      assert.equal((await counts(db)).products, 62);
      r = spawnSync(process.execPath, [script, '--yes'], { env, encoding: 'utf8' });
      assert.equal(r.status, 1); assert.match(r.stderr, /already has data/); assert.equal((await counts(db)).products, 62);
    } finally { await h.dropTestDatabase(db); }
  });
});
