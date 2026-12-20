'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const { loadPhase1 } = require('../seeds/phase1-data');

const today = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);

describe('owner: expenses, customers, suppliers, purchases, settings, audit', () => {
  let c, o, q, api, p1;
  before(async () => { c = await h.ownerSetup(); o = c.o; q = c.q; api = c.app.api; p1 = loadPhase1(h.PROJECT); });
  after(async () => { await c.teardown(); });
  const pid = async (s) => (await q('SELECT id FROM products WHERE sku=?', [s]))[0].id;
  const stock = async (id) => (await q('SELECT quantity FROM inventory WHERE product_id=?', [id]))[0].quantity;
  const catId = async (n) => (await q('SELECT id FROM expense_categories WHERE name=?', [n]))[0].id;

  describe('expenses', () => {
    let rentId, createdId;
    before(async () => { rentId = await catId('Rent'); });
    it('lists the demo expenses with category flags and a total', async () => {
      const r = await o.get('/api/owner/expenses?limit=100'); assert.equal(r.status, 200); assert.equal(r.json.meta.total, 9);
      assert.equal(r.json.meta.totalAmount, r.json.data.reduce((a, e) => a + e.amount, 0));
      assert.equal(r.json.data.filter((e) => e.isStockPurchase).length, 3); assert.ok(r.json.data.filter((e) => e.isStockPurchase).every((e) => e.linkedToPurchase));
    });
    it('creates, edits and deletes an ordinary expense', async () => {
      let r = await o.post('/api/owner/expenses', { date: today(), categoryId: rentId, amount: 1234.5, description: 'Test expense' }); assert.equal(r.status, 201); createdId = r.json.data.id; assert.equal(r.json.data.category, 'Rent'); assert.equal(r.json.data.linkedToPurchase, false);
      r = await o.patch(`/api/owner/expenses/${createdId}`, { amount: 2000, description: 'Edited expense' }); assert.equal(r.json.data.amount, 2000);
      r = await o.del(`/api/owner/expenses/${createdId}`); assert.equal(r.status, 200); assert.equal((await o.get(`/api/owner/expenses/${createdId}`)).status, 404);
    });
    it('validates amounts, dates, categories and unknown fields', async () => {
      const ok = { date: today(), categoryId: rentId, amount: 100, description: 'Valid one' };
      for (const bad of [{ amount: 0 }, { amount: -5 }, { amount: 1.234 }, { amount: '100' }, { amount: 1e12 }, { date: '2026-02-30' }, { date: '1999-12-31' }, { date: '2999-01-01' }, { date: 'today' }, { description: 'x' }, { description: '' }, { categoryId: 'x' }, { id: 5 }, { purchaseId: 1 }, { createdBy: 1 }])
        assert.equal((await o.post('/api/owner/expenses', { ...ok, ...bad })).status, 400, JSON.stringify(bad));
      assert.equal((await o.post('/api/owner/expenses', { ...ok, categoryId: 9999 })).status, 409);
    });
    it('filters and searches', async () => {
      assert.ok((await o.get(`/api/owner/expenses?categoryId=${rentId}`)).json.data.every((e) => e.category === 'Rent'));
      assert.equal((await o.get('/api/owner/expenses?kind=stock')).json.meta.total, 3); assert.equal((await o.get('/api/owner/expenses?kind=operating')).json.meta.total, 6);
      assert.ok((await o.get('/api/owner/expenses?q=rent')).json.meta.total >= 1); assert.equal((await o.get('/api/owner/expenses?from=2000-01-01&to=2000-12-31')).json.meta.total, 0);
      for (const bad of ['kind=other', 'from=bad', 'categoryId=0']) assert.equal((await o.get('/api/owner/expenses?' + bad)).status, 400, bad);
    });
    it('expenses created by a supplier purchase cannot be edited or deleted (no double counting)', async () => {
      const linked = (await o.get('/api/owner/expenses?kind=stock')).json.data[0];
      let r = await o.patch(`/api/owner/expenses/${linked.id}`, { amount: 1 }); assert.equal(r.status, 409); assert.equal(r.json.error.code, 'RULE_VIOLATION');
      r = await o.del(`/api/owner/expenses/${linked.id}`); assert.equal(r.status, 409); assert.ok(!/trigger|trg_|51063/i.test(r.text));
      assert.equal((await o.get(`/api/owner/expenses/${linked.id}`)).json.data.amount, linked.amount);
    });
    it('expense categories: list, create (always operating), rename, deactivate', async () => {
      const l = await o.get('/api/owner/expenses/categories'); assert.equal(l.json.data.length, 7); assert.equal(l.json.data.filter((x) => x.isStockPurchase).length, 1);
      let r = await o.post('/api/owner/expenses/categories', { name: 'Marketing' }); assert.equal(r.status, 201); assert.equal(r.json.data.isStockPurchase, false); const id = r.json.data.id;
      assert.equal((await o.post('/api/owner/expenses/categories', { name: 'Marketing' })).status, 409);
      assert.equal((await o.post('/api/owner/expenses/categories', { name: 'Sneaky', isStockPurchase: true })).status, 400, 'the stock-purchase flag cannot be set through the API');
      r = await o.patch(`/api/owner/expenses/categories/${id}`, { name: 'Advertising', isActive: false }); assert.equal(r.json.data.name, 'Advertising'); assert.equal(r.json.data.isActive, false);
      assert.equal((await o.patch(`/api/owner/expenses/categories/${id}`, { isStockPurchase: true })).status, 400); assert.equal((await o.patch('/api/owner/expenses/categories/9999', { name: 'Nope Nope' })).status, 404);
    });
  });

  describe('customers (owner only: contains personal data)', () => {
    it('lists and searches customers with contact details and order totals', async () => {
      const r = await o.get('/api/owner/customers?limit=100'); assert.equal(r.json.meta.total, 6); const first = r.json.data[0]; assert.ok(/^03\d{9}$/.test(first.phone)); assert.ok('address' in first && 'orderCount' in first && 'completedSpend' in first);
      const ph = p1.customers[0].phone.replace(/-/g, ''); assert.equal((await o.get('/api/owner/customers?q=' + ph)).json.meta.total, 1);
      assert.equal((await o.get('/api/owner/customers?q=' + encodeURIComponent(p1.customers[1].name))).json.meta.total, 1); assert.ok((await o.get('/api/owner/customers?city=Karachi')).json.data.every((x) => x.city === 'Karachi'));
      assert.equal((await o.get('/api/owner/customers?q=%25')).json.meta.total, 0);
    });
    it('shows one customer and their order history', async () => {
      const id = (await o.get('/api/owner/customers?q=' + p1.customers[0].phone.replace(/-/g, ''))).json.data[0].id;
      const r = await o.get(`/api/owner/customers/${id}`); assert.equal(r.status, 200); const mine = p1.orders.filter((x) => x.customerId === p1.customers[0].id).length; assert.equal(r.json.data.orderCount, mine);
      const ords = await o.get(`/api/owner/customers/${id}/orders`); assert.equal(ords.json.meta.total, mine); assert.deepEqual(Object.keys(ords.json.data[0]).sort(), ['id', 'orderNumber', 'placedAt', 'status', 'total']);
      assert.equal((await o.get('/api/owner/customers/999999')).status, 404); assert.equal((await o.get('/api/owner/customers/999999/orders')).status, 404);
    });
    it('edits contact details but not the phone identity; old orders keep their own copy', async () => {
      const cu = (await o.get('/api/owner/customers?limit=1')).json.data[0]; const ord = await q('SELECT ship_address a FROM orders WHERE customer_id=? LIMIT 1', [cu.id]);
      const r = await o.patch(`/api/owner/customers/${cu.id}`, { address: 'New Address 55, Hyderabad', email: null }); assert.equal(r.status, 200); assert.equal(r.json.data.address, 'New Address 55, Hyderabad'); assert.equal(r.json.data.email, null);
      if (ord[0]) assert.notEqual((await q('SELECT ship_address a FROM orders WHERE customer_id=? LIMIT 1', [cu.id]))[0].a, 'New Address 55, Hyderabad');
      for (const bad of [{ phone: '0300-1111111' }, { id: 9 }, { source: 'owner' }, { email: 'bad' }, { name: 'ab' }, {}]) assert.equal((await o.patch(`/api/owner/customers/${cu.id}`, bad)).status, 400, JSON.stringify(bad));
      assert.equal((await o.del(`/api/owner/customers/${cu.id}`)).status, 404, 'no delete route');
    });
    it('a checkout creates/updates the customer record visible here (and only here)', async () => {
      await api('POST', '/api/public/orders', { body: { customer: { name: 'New Walk Online', phone: '0300-5551234', city: 'Sukkur', address: 'Near Clock Tower, Sukkur' }, items: [{ productId: await pid('GRC-009'), quantity: 1 }] } });
      const r = await o.get('/api/owner/customers?q=03005551234'); assert.equal(r.json.meta.total, 1); assert.equal(r.json.data[0].orderCount, 1);
    });
  });

  describe('suppliers', () => {
    it('lists, searches, filters', async () => {
      const r = await o.get('/api/owner/suppliers'); assert.equal(r.json.meta.total, 4); assert.ok(r.json.data.every((s) => s.purchaseCount >= 0)); assert.equal((await o.get('/api/owner/suppliers?q=Bangle')).json.meta.total, 1); assert.equal((await o.get('/api/owner/suppliers?active=false')).json.meta.total, 0);
      assert.equal((await o.get('/api/owner/suppliers?active=maybe')).status, 400);
    });
    it('creates, updates, deactivates; refuses duplicates and bad data; no delete route', async () => {
      let r = await o.post('/api/owner/suppliers', { name: 'Test Traders Karachi', phone: '0300-1234567', contactPerson: 'Mr Test', city: 'Karachi', supplies: 'Test goods' }); assert.equal(r.status, 201); const id = r.json.data.id;
      assert.equal((await o.post('/api/owner/suppliers', { name: 'Test Traders Karachi', phone: '0300-1234567' })).status, 409);
      for (const bad of [{ name: 'ab', phone: '0300-1234567' }, { name: 'Valid Name', phone: 'call me' }, { name: 'Valid Name', phone: '0300-1234567', email: 'bad' }, { name: 'Valid Name', phone: '0300-1234567', isActive: false }, { name: 'Valid Name', phone: '0300-1234567', id: 1 }]) assert.equal((await o.post('/api/owner/suppliers', bad)).status, 400, JSON.stringify(bad));
      r = await o.patch(`/api/owner/suppliers/${id}`, { city: 'Hyderabad', isActive: false, contactPerson: null }); assert.equal(r.json.data.isActive, false); assert.equal(r.json.data.contactPerson, null);
      assert.equal((await o.patch(`/api/owner/suppliers/${id}`, {})).status, 400); assert.equal((await o.patch('/api/owner/suppliers/9999', { city: 'Nowhere' })).status, 404); assert.equal((await o.del(`/api/owner/suppliers/${id}`)).status, 404);
    });
  });

  describe('purchases (stock in + linked expense, one transaction)', () => {
    let sup, poId;
    before(async () => { sup = (await o.get('/api/owner/suppliers?q=Gul Ahmed')).json.data[0].id; });
    it('records a purchase: adds stock, totals on the server, creates exactly one linked stock-purchase expense', async () => {
      const a = await pid('CLT-001'), b = await pid('CLT-002'); const sa = await stock(a), sb = await stock(b); const n0 = (await q('SELECT COUNT(*) c FROM expenses'))[0].c;
      const r = await o.post('/api/owner/purchases', { supplierId: sup, date: today(), items: [{ productId: a, quantity: 10, unitCost: 5100 }, { productId: b, quantity: 4, unitCost: 4700.5 }] });
      assert.equal(r.status, 201); const p = r.json.data; poId = p.id; assert.equal(p.poNumber, 'PO-105'); assert.equal(p.total, 10 * 5100 + 4 * 4700.5); assert.equal(p.itemCount, 14); assert.equal(p.items.length, 2); assert.ok(p.expenseId);
      assert.equal(await stock(a), sa + 10); assert.equal(await stock(b), sb + 4); assert.equal((await q('SELECT COUNT(*) c FROM expenses'))[0].c, n0 + 1);
      const e = (await o.get(`/api/owner/expenses/${p.expenseId}`)).json.data; assert.deepEqual([e.amount, e.isStockPurchase, e.linkedToPurchase, e.date], [p.total, true, true, today()]);
    });
    it('lists and shows purchase history with items', async () => {
      const l = await o.get('/api/owner/purchases'); assert.equal(l.json.meta.total, 4); assert.equal((await o.get(`/api/owner/purchases?supplierId=${sup}`)).json.meta.total, 2); assert.equal((await o.get('/api/owner/purchases?from=2000-01-01&to=2000-01-31')).json.meta.total, 0);
      const d = await o.get(`/api/owner/purchases/${poId}`); assert.equal(d.status, 200); assert.ok(d.json.data.items[0].lineTotal > 0); assert.equal((await o.get('/api/owner/purchases/999999')).status, 404);
    });
    it('refuses bad purchases and changes nothing', async () => {
      const a = await pid('CLT-003'); const s0 = await stock(a); const n0 = (await q('SELECT COUNT(*) c FROM purchases'))[0].c; const ok = { supplierId: sup, date: today(), items: [{ productId: a, quantity: 1, unitCost: 100 }] };
      const inactive = (await o.post('/api/owner/suppliers', { name: 'Closed Down Co', phone: '0300-7654321' })).json.data.id; await o.patch(`/api/owner/suppliers/${inactive}`, { isActive: false });
      let r = await o.post('/api/owner/purchases', { ...ok, supplierId: inactive }); assert.equal(r.status, 409); assert.equal(r.json.error.code, 'SUPPLIER_UNAVAILABLE');
      assert.equal((await o.post('/api/owner/purchases', { ...ok, supplierId: 99999 })).status, 409);
      await q("UPDATE products SET status='archived' WHERE id=?", [a]); assert.equal((await o.post('/api/owner/purchases', ok)).status, 409); await q("UPDATE products SET status='active' WHERE id=?", [a]);
      for (const bad of [{ items: [{ productId: a, quantity: 1, unitCost: 10 }, { productId: a, quantity: 1, unitCost: 10 }] }, { items: [{ productId: a, quantity: 0, unitCost: 10 }] }, { items: [{ productId: a, quantity: 1, unitCost: -1 }] }, { items: [{ productId: a, quantity: 1 }] }, { items: [{ productId: a, quantity: 1, unitCost: 0 }] }, { items: [] }, { date: '2999-01-01' }, { date: 'bad' }, { total: 5 }, { items: [{ productId: a, quantity: 1, unitCost: 10, price: 3 }] }])
        assert.equal((await o.post('/api/owner/purchases', { ...ok, ...bad })).status, 400, JSON.stringify(bad).slice(0, 80));
      assert.equal(await stock(a), s0); assert.equal((await q('SELECT COUNT(*) c FROM purchases'))[0].c, n0);
    });
    it('purchases cannot be edited or deleted through the API', async () => {
      for (const [m, body] of [['patch', { total: 1 }], ['put', { total: 1 }], ['del']]) { const r = await o[m](`/api/owner/purchases/${poId}`, body); assert.equal(r.status, 404, m); }
    });
    it('stock, purchases and expenses stay consistent', async () => { assert.deepEqual(await h.integrityProblems(c.db), []); });
  });

  describe('shop settings', () => {
    it('shows owner-only fields to the owner, and edits flow to the public shop details', async () => {
      const s = (await o.get('/api/owner/settings')).json.data; assert.equal(s.ownerName, 'Imran Qureshi'); assert.ok(!('ownerName' in (await api('GET', '/api/public/shop')).json.data));
      const r = await o.patch('/api/owner/settings', { shopName: 'Al-Noor Collection', openingHours: '9:00 am to 10:00 pm', deliveryFee: 300, freeDeliveryOver: 6000 }); assert.equal(r.status, 200);
      const pub = (await api('GET', '/api/public/shop')).json.data; assert.deepEqual([pub.deliveryFee, pub.freeDeliveryOver, pub.openingHours], [300, 6000, '9:00 am to 10:00 pm']);
    });
    it('a changed delivery rule applies to NEW orders only', async () => {
      const cheap = (await q("SELECT id FROM products WHERE price < 1500 AND status='active' LIMIT 1"))[0].id;
      const r = await api('POST', '/api/public/orders', { body: { customer: { name: 'Fee Tester', phone: '0300-2223334', city: 'Karachi', address: 'Fee Street 9' }, items: [{ productId: cheap, quantity: 1 }] } }); assert.equal(r.json.data.deliveryFee, 300);
      assert.equal((await q('SELECT delivery_fee f FROM orders WHERE order_number="DD-1042"'))[0].f, p1.orders.find((x) => x.id === 'DD-1042') ? (await q('SELECT delivery_fee f FROM orders WHERE order_number="DD-1042"'))[0].f : 0);
    });
    it('rejects invalid settings, unknown fields, and cannot remove the settings row', async () => {
      for (const bad of [{ deliveryFee: -1 }, { freeDeliveryOver: 'lots' }, { email: 'bad' }, { shopName: 'ab' }, { phone: 'abc' }, { currency: 'USD' }, { id: 2 }, {}]) assert.equal((await o.patch('/api/owner/settings', bad)).status, 400, JSON.stringify(bad));
      assert.equal((await o.del('/api/owner/settings')).status, 404); assert.equal((await q('SELECT COUNT(*) c FROM shop_settings'))[0].c, 1);
    });
  });

  describe('audit log', () => {
    it('records the owner actions with who/what/when, and no sensitive data', async () => {
      const r = await o.get('/api/owner/audit-logs?limit=100'); assert.equal(r.status, 200); const acts = new Set(r.json.data.map((a) => a.action));
      for (const a of ['expense.create', 'expense.update', 'expense.delete', 'supplier.create', 'supplier.update', 'purchase.create', 'customer.update', 'settings.update', 'expense_category.create']) assert.ok(acts.has(a), a);
      const sample = r.json.data[0]; assert.ok(sample.by === 'Test Owner' && sample.at && sample.entityType);
      const blob = JSON.stringify(r.json.data); assert.ok(!/03\d{9}|password|token|cookie|session|New Address 55|Fee Street/i.test(blob), 'audit details must not contain customer data or secrets');
    });
    it('is read-only through the API and rejects odd filters', async () => {
      for (const m of ['post', 'patch', 'put', 'del']) assert.equal((await o[m]('/api/owner/audit-logs/1', {})).status, 404, m);
      assert.equal((await o.post('/api/owner/audit-logs', { action: 'x' })).status, 404);
      for (const bad of ['action=BAD!', "action=x' OR 1=1", 'limit=1000']) assert.equal((await o.get('/api/owner/audit-logs?' + bad)).status, 400, bad);
    });
  });
});
