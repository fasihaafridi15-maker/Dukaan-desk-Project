'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

describe('owner: products, categories, inventory', () => {
  let c, o, q, api;
  before(async () => { c = await h.ownerSetup(); o = c.o; q = c.q; api = c.app.api; });
  after(async () => { await c.teardown(); });
  const sku = async (s) => (await q('SELECT id FROM products WHERE sku=?', [s]))[0].id;
  const stock = async (id) => (await q('SELECT quantity FROM inventory WHERE product_id=?', [id]))[0].quantity;
  const NEWP = { sku: 'tst-001', name: 'Test Embroidered Shawl', categoryId: 1, description: 'A test product', price: 2500, cost: 1500 };

  describe('products', () => {
    it('lists everything (including cost and stock), with paging, search, filters and sorting', async () => {
      let r = await o.get('/api/owner/products?limit=100'); assert.equal(r.status, 200); assert.equal(r.json.meta.total, 62);
      assert.deepEqual(Object.keys(r.json.data[0]).sort(), ['category', 'categoryId', 'cost', 'createdAt', 'description', 'id', 'image', 'name', 'price', 'reorderLevel', 'sku', 'status', 'stock', 'updatedAt']);
      assert.equal((await o.get('/api/owner/products?categoryId=1&limit=100')).json.meta.total, 11);
      assert.equal((await o.get('/api/owner/products?status=draft')).json.meta.total, 0);
      assert.ok((await o.get('/api/owner/products?q=CLT-00')).json.meta.total >= 9);
      const prices = (await o.get('/api/owner/products?sort=price&dir=desc&limit=100')).json.data.map((p) => p.price); assert.deepEqual(prices, [...prices].sort((a, b) => b - a));
      assert.equal((await o.get('/api/owner/products?limit=10&page=3')).json.data.length, 10);
    });
    it('reads one product with its images; 404 for unknown; 400 for malformed ids', async () => {
      const id = await sku('CLT-001'); const r = await o.get(`/api/owner/products/${id}`); assert.equal(r.status, 200); assert.equal(r.json.data.sku, 'CLT-001'); assert.deepEqual(r.json.data.images, ['images/products/clothing/cl1.jpg']);
      assert.equal((await o.get('/api/owner/products/999999')).status, 404);
      for (const bad of ['abc', '0', '-1', '1.5']) assert.equal((await o.get(`/api/owner/products/${bad}`)).status, 400, bad);
    });
    it('creates a product: draft by default, stock 0, inventory row made by the database, SKU upper-cased', async () => {
      const r = await o.post('/api/owner/products', { ...NEWP, images: ['images/products/clothing/cl1.jpg'] }); assert.equal(r.status, 201);
      const p = r.json.data; assert.equal(p.sku, 'TST-001'); assert.equal(p.status, 'draft'); assert.equal(p.stock, 0); assert.deepEqual(p.images, ['images/products/clothing/cl1.jpg']);
      assert.equal((await q('SELECT COUNT(*) c FROM inventory WHERE product_id=?', [p.id]))[0].c, 1);
      assert.equal((await api('GET', `/api/public/products/${p.id}`)).status, 404, 'a draft is invisible to customers');
      const act = await o.patch(`/api/owner/products/${p.id}`, { status: 'active' }); assert.equal(act.json.data.status, 'active'); assert.equal((await api('GET', `/api/public/products/${p.id}`)).status, 200);
    });
    it('rejects invalid product data', async () => {
      const bad = [{ ...NEWP, price: 0 }, { ...NEWP, price: -5 }, { ...NEWP, price: 10.005 }, { ...NEWP, price: '100' }, { ...NEWP, price: 1e12 }, { ...NEWP, cost: -1 }, { ...NEWP, sku: 'ab' }, { ...NEWP, sku: 'has space' }, { ...NEWP, sku: "X'; DROP--" },
        { ...NEWP, name: 'ab' }, { ...NEWP, categoryId: 'x' }, { ...NEWP, name: 'x'.repeat(151) }, { ...NEWP, description: 'x'.repeat(1001) }, { ...NEWP, status: 'archived' }, { ...NEWP, name: 'Bad\u0000Name' }];
      for (const b of bad) assert.equal((await o.post('/api/owner/products', { ...b, sku: b.sku === NEWP.sku ? 'VAL-' + Math.floor(Math.random() * 1e6) : b.sku })).status, 400, JSON.stringify(b).slice(0, 90));
    });
    it('rejects unknown fields: mass assignment of id, stock, timestamps, status etc.', async () => {
      for (const extra of [{ id: 5 }, { stock: 999 }, { quantity: 5 }, { createdAt: '2020-01-01' }, { isAdmin: true }, { reorderLevel: 1 }]) assert.equal((await o.post('/api/owner/products', { ...NEWP, sku: 'MA-' + Math.floor(Math.random() * 1e6), ...extra })).status, 400, JSON.stringify(extra));
      const id = await sku('CLT-002'); const s0 = await stock(id);
      for (const extra of [{ stock: 500 }, { quantity: 500 }, { id: 1 }, { status: 'archived' }, { createdAt: 'x' }]) assert.equal((await o.patch(`/api/owner/products/${id}`, extra)).status, 400, JSON.stringify(extra));
      assert.equal((await o.patch(`/api/owner/products/${id}`, {})).status, 400); assert.equal(await stock(id), s0);
    });
    it('a duplicate SKU or unknown category gives a clean 409, never a database message', async () => {
      let r = await o.post('/api/owner/products', { ...NEWP, sku: 'CLT-001' }); assert.equal(r.status, 409); assert.equal(r.json.error.code, 'DUPLICATE'); assert.ok(!/Duplicate entry|uq_|products/i.test(r.text));
      r = await o.post('/api/owner/products', { ...NEWP, sku: 'NOCAT-1', categoryId: 999 }); assert.equal(r.status, 409); assert.ok(!/foreign key|constraint|fk_/i.test(r.text));
      assert.equal((await o.patch(`/api/owner/products/${await sku('CLT-002')}`, { sku: 'CLT-001' })).status, 409);
    });
    it('image paths must be existing files under images/ (no traversal, no URLs, no missing files)', async () => {
      for (const p of ['images/../backend/.env', '../etc/passwd', 'http://evil.example/x.jpg', '/etc/passwd.jpg', 'images/products/clothing/nope.jpg', 'images/x.php', 'images/products/..%2f..%2fsecret.jpg', 'js/common.js'])
        assert.equal((await o.post('/api/owner/products', { ...NEWP, sku: 'IMG-' + Math.floor(Math.random() * 1e6), images: [p] })).status, 400, p);
      const id = await sku('CLT-003');
      let r = await o.put(`/api/owner/products/${id}/images`, { paths: ['images/products/clothing/cl3.jpg', 'images/products/clothing/cl1.jpg'] }); assert.equal(r.status, 200); assert.deepEqual(r.json.data.images, ['images/products/clothing/cl3.jpg', 'images/products/clothing/cl1.jpg']);
      assert.equal((await o.put(`/api/owner/products/${id}/images`, { paths: ['images/products/clothing/cl3.jpg', 'images/products/clothing/cl3.jpg'] })).status, 400);
      assert.equal((await o.put(`/api/owner/products/${id}/images`, { paths: ['images/products/clothing/missing.jpg'] })).status, 400);
      assert.equal((await o.put(`/api/owner/products/${id}/images`, { paths: 'x' })).status, 400);
      assert.deepEqual((await o.get(`/api/owner/products/${id}`)).json.data.images, ['images/products/clothing/cl3.jpg', 'images/products/clothing/cl1.jpg'], 'failed attempts changed nothing');
      await o.put(`/api/owner/products/${id}/images`, { paths: ['images/products/clothing/cl3.jpg'] });
    });
    it('changing a price never alters old orders', async () => {
      const id = await sku('ACC-001'); const [{ price }] = await q('SELECT price FROM products WHERE id=?', [id]);
      const ord = (await api('POST', '/api/public/orders', { body: { customer: { name: 'Price Test', phone: '0300-1112223', city: 'Karachi', address: 'Price Street 1' }, items: [{ productId: id, quantity: 1 }] } })).json.data;
      const r = await o.patch(`/api/owner/products/${id}/price`, { price: price + 100 }); assert.equal(r.status, 200); assert.equal(r.json.data.price, price + 100);
      assert.equal((await q('SELECT oi.unit_price p FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.order_number=?', [ord.orderNumber]))[0].p, price);
      assert.equal((await api('GET', `/api/public/products/${id}`)).json.data.price, price + 100);
      assert.equal((await o.patch(`/api/owner/products/${id}/price`, { price: 0 })).status, 400);
    });
    it('archiving hides the product from customers but keeps history; there is no delete route', async () => {
      const id = await sku('GRC-004'); const r = await o.post(`/api/owner/products/${id}/archive`); assert.equal(r.status, 200); assert.equal(r.json.data.status, 'archived');
      assert.equal((await api('GET', `/api/public/products/${id}`)).status, 404); assert.equal((await o.get('/api/owner/products?status=archived')).json.meta.total, 1);
      assert.equal((await o.post('/api/owner/products/999999/archive')).status, 404);
      const del = await o.del(`/api/owner/products/${id}`); assert.equal(del.status, 404); assert.equal((await q('SELECT COUNT(*) c FROM products WHERE id=?', [id]))[0].c, 1);
    });
  });

  describe('categories', () => {
    it('lists all categories with product counts', async () => { const r = await o.get('/api/owner/categories'); assert.equal(r.json.data.length, 7); assert.equal(r.json.data.find((x) => x.slug === 'clothing').productCount, 11 + 1); });
    it('creates, renames and deactivates; deactivated categories vanish from the storefront', async () => {
      let r = await o.post('/api/owner/categories', { name: 'Home Decor' }); assert.equal(r.status, 201); assert.equal(r.json.data.slug, 'home-decor');
      assert.equal((await o.post('/api/owner/categories', { name: 'Home Decor' })).status, 409);
      const id = r.json.data.id; r = await o.patch(`/api/owner/categories/${id}`, { name: 'Home & Decor', isActive: false }); assert.equal(r.json.data.isActive, false);
      assert.ok(!(await api('GET', '/api/public/categories')).json.data.some((x) => x.id === id));
      for (const bad of [{ slug: 'Bad Slug' }, { sortOrder: -1 }, { isActive: 'yes' }, { id: 4 }, { coverImagePath: 'images/nope.jpg' }, {}]) assert.equal((await o.patch(`/api/owner/categories/${id}`, bad)).status, 400, JSON.stringify(bad));
      assert.equal((await o.patch('/api/owner/categories/9999', { name: 'Nope Nope' })).status, 404);
      assert.equal((await o.del(`/api/owner/categories/${id}`)).status, 404);
    });
  });

  describe('inventory', () => {
    it('lists stock with levels and filters (archived hidden by default)', async () => {
      const all = await o.get('/api/owner/inventory?limit=100'); assert.equal(all.status, 200); assert.ok(all.json.meta.total >= 62);
      for (const i of all.json.data) assert.equal(i.level, i.stock === 0 ? 'out' : i.stock <= i.reorderLevel ? 'low' : 'ok');
      const low = await o.get('/api/owner/inventory?level=low&limit=100'); assert.ok(low.json.data.every((i) => i.level === 'low'));
      const out = await o.get('/api/owner/inventory?level=out&limit=100'); assert.ok(out.json.data.every((i) => i.stock === 0));
      assert.ok(!all.json.data.some((i) => i.status === 'archived'));
    });
    it('low-stock list matches the database view', async () => {
      const r = await o.get('/api/owner/inventory/low-stock'); const v = await q('SELECT COUNT(*) c FROM v_low_stock'); assert.equal(r.json.data.length, v[0].c);
    });
    it('adjusts stock with a reason, writes a ledger row, and never goes below zero', async () => {
      const id = await sku('CLT-004'); const s0 = await stock(id);
      let r = await o.post(`/api/owner/inventory/${id}/adjust`, { delta: 5, reason: 'Found extra stock' }); assert.equal(r.status, 200); assert.equal(r.json.data.stock, s0 + 5);
      r = await o.post(`/api/owner/inventory/${id}/adjust`, { delta: -3, reason: 'Damaged in shop' }); assert.equal(r.json.data.stock, s0 + 2);
      r = await o.post(`/api/owner/inventory/${id}/adjust`, { delta: -(s0 + 3), reason: 'Too many' }); assert.equal(r.status, 409); assert.equal(r.json.error.code, 'INSUFFICIENT_STOCK'); assert.equal(await stock(id), s0 + 2);
      for (const b of [{ delta: 0, reason: 'nothing' }, { delta: 1.5, reason: 'half' }, { delta: '3', reason: 'string' }, { delta: 1 }, { delta: 1, reason: 'x' }, { delta: 2000000, reason: 'too much' }, { delta: 1, reason: 'ok reason', stock: 5 }]) assert.equal((await o.post(`/api/owner/inventory/${id}/adjust`, b)).status, 400, JSON.stringify(b));
      const m = await o.get(`/api/owner/inventory/${id}/movements`); assert.equal(m.status, 200); const top = m.json.data[0]; assert.deepEqual([top.type, top.change, top.stockAfter, top.reason], ['adjustment', -3, s0 + 2, 'Damaged in shop']); assert.ok(top.by);
      assert.equal(m.json.data[1].change, 5);
    });
    it('sets a counted stock level; refuses no-op and invalid counts', async () => {
      const id = await sku('CLT-005'); let r = await o.post(`/api/owner/inventory/${id}/set`, { quantity: 7, reason: 'Shelf count' }); assert.equal(r.json.data.stock, 7);
      assert.equal((await o.post(`/api/owner/inventory/${id}/set`, { quantity: 7, reason: 'Same again' })).status, 400);
      for (const b of [{ quantity: -1, reason: 'neg' }, { quantity: 1.5, reason: 'frac' }, { quantity: 1 }, { quantity: 99999999, reason: 'huge' }]) assert.equal((await o.post(`/api/owner/inventory/${id}/set`, b)).status, 400, JSON.stringify(b));
      assert.equal((await o.post('/api/owner/inventory/999999/set', { quantity: 1, reason: 'unknown' })).status, 404);
    });
    it('the ledger lists real history (opening, orders, adjustments) newest first, paged', async () => {
      const id = await sku('CLT-001'); const m = await o.get(`/api/owner/inventory/${id}/movements?limit=3&page=1`); assert.equal(m.json.data.length, 3); assert.ok(m.json.meta.total >= 3);
      const ids = (await o.get(`/api/owner/inventory/${id}/movements?limit=100`)).json.data.map((x) => x.id); assert.deepEqual(ids, [...ids].sort((a, b) => b - a));
      assert.equal((await o.get('/api/owner/inventory/999999/movements')).status, 404);
    });
    it('changes the reorder level without touching stock', async () => {
      const id = await sku('CLT-006'); const s0 = await stock(id); const r = await o.patch(`/api/owner/inventory/${id}/reorder-level`, { reorderLevel: 9 }); assert.equal(r.json.data.reorderLevel, 9); assert.equal(await stock(id), s0);
      assert.equal((await o.patch(`/api/owner/inventory/${id}/reorder-level`, { reorderLevel: -1 })).status, 400);
    });
    it('stock numbers can only change through ledger-writing operations (integrity check)', async () => {
      assert.deepEqual(await h.integrityProblems(c.db), []);
    });
    it('every write above left an audit trail with no sensitive data', async () => {
      const r = await o.get('/api/owner/audit-logs?limit=100'); const actions = new Set(r.json.data.map((a) => a.action));
      for (const a of ['product.create', 'product.update', 'product.price', 'product.archive', 'product.images', 'category.create', 'stock.adjust', 'stock.set', 'stock.reorder_level']) assert.ok(actions.has(a), a);
      assert.ok(!/03\d{9}|password|token|cookie/i.test(JSON.stringify(r.json.data)));
    });
  });
});
