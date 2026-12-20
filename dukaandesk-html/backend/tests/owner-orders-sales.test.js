'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const { loadPhase1 } = require('../seeds/phase1-data');

const CUST = { name: 'Order Tester', phone: '0333-1234567', city: 'Karachi', address: 'Test Street 12, Karachi' };

describe('owner: orders and walk-in sales', () => {
  let c, o, q, api, p1;
  before(async () => { c = await h.ownerSetup(); o = c.o; q = c.q; api = c.app.api; p1 = loadPhase1(h.PROJECT); });
  after(async () => { await c.teardown(); });
  const pid = async (s) => (await q('SELECT id FROM products WHERE sku=?', [s]))[0].id;
  const stock = async (id) => (await q('SELECT quantity FROM inventory WHERE product_id=?', [id]))[0].quantity;
  const place = async (id, qty = 1) => { const r = await api('POST', '/api/public/orders', { body: { customer: CUST, items: [{ productId: id, quantity: qty }] } }); assert.equal(r.status, 201, r.text); return r.json.data; };
  const oid = async (num) => (await q('SELECT id FROM orders WHERE order_number=?', [num]))[0].id;

  describe('orders: viewing', () => {
    it('lists the 14 demo orders with Phase 1 status counts, and filters by status', async () => {
      const r = await o.get('/api/owner/orders?limit=100'); assert.equal(r.json.meta.total, 14);
      for (const st of ['pending', 'processing', 'completed', 'cancelled']) assert.equal((await o.get(`/api/owner/orders?status=${st}&limit=100`)).json.meta.total, p1.orders.filter((x) => x.status.toLowerCase() === st).length, st);
      assert.deepEqual(Object.keys(r.json.data[0]).sort(), ['cancelReason', 'cancelledAt', 'completedAt', 'createdVia', 'customer', 'customerId', 'deliveryFee', 'id', 'itemCount', 'orderNumber', 'paymentMethod', 'placedAt', 'status', 'subtotal', 'total']);
    });
    it('searches by order number, customer name and phone; filters by Pakistan date; sorts', async () => {
      assert.equal((await o.get('/api/owner/orders?q=DD-1042')).json.meta.total, 1);
      const cust = p1.customers[0]; assert.ok((await o.get('/api/owner/orders?q=' + encodeURIComponent(cust.name.split(' ')[0]))).json.meta.total >= 1);
      assert.ok((await o.get('/api/owner/orders?q=' + cust.phone.replace(/-/g, ''))).json.meta.total >= 1);
      const today = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
      assert.ok((await o.get(`/api/owner/orders?from=${today}&to=${today}`)).json.meta.total >= 1);
      assert.equal((await o.get('/api/owner/orders?from=2000-01-01&to=2000-01-02')).json.meta.total, 0);
      const t = (await o.get('/api/owner/orders?sort=total&limit=100')).json.data.map((x) => x.total); assert.deepEqual(t, [...t].sort((a, b) => b - a));
      for (const bad of ['status=hacked', 'from=2026-13-01', 'from=2026-12-10&to=2026-12-01', 'sort=cost', 'q=' + 'x'.repeat(101), 'page=0', "status=pending' OR '1'='1"]) assert.equal((await o.get('/api/owner/orders?' + bad)).status, 400, bad);
    });
    it('shows one order with item snapshots, and its history; 404/400 on bad ids', async () => {
      const id = await oid('DD-1042'); const r = await o.get(`/api/owner/orders/${id}`); assert.equal(r.status, 200);
      assert.equal(r.json.data.orderNumber, 'DD-1042'); assert.ok(r.json.data.items.length >= 1); assert.ok('unitCost' in r.json.data.items[0]); assert.ok(r.json.data.customer.phone);
      assert.ok(!('publicToken' in r.json.data) && !/public_token|[0-9a-f]{32}/.test(JSON.stringify(r.json.data)), 'the buyer\'s secret token is never shown to anyone else');
      const hist = await o.get(`/api/owner/orders/${id}/history`); assert.equal(hist.json.data[0].to, 'pending'); assert.equal(hist.json.data[0].by, 'Customer checkout');
      assert.equal((await o.get('/api/owner/orders/999999')).status, 404); assert.equal((await o.get('/api/owner/orders/abc')).status, 400); assert.equal((await o.get('/api/owner/orders/999999/history')).status, 404);
    });
  });

  describe('orders: status rules', () => {
    it('follows pending -> processing -> completed and records every step with who did it', async () => {
      const num = (await place(await pid('GRC-005'))).orderNumber; const id = await oid(num);
      assert.equal((await o.post(`/api/owner/orders/${id}/status`, { status: 'completed' })).status, 409, 'cannot skip processing');
      let r = await o.post(`/api/owner/orders/${id}/status`, { status: 'processing', note: 'Packed' }); assert.equal(r.status, 200); assert.equal(r.json.data.status, 'processing');
      r = await o.post(`/api/owner/orders/${id}/status`, { status: 'completed' }); assert.equal(r.json.data.status, 'completed'); assert.ok(r.json.data.completedAt);
      const hist = (await o.get(`/api/owner/orders/${id}/history`)).json.data; assert.deepEqual(hist.map((x) => x.to), ['pending', 'processing', 'completed']); assert.equal(hist[1].by, 'Test Owner'); assert.equal(hist[1].note, 'Packed');
    });
    it('final states are final: completed and cancelled orders cannot move', async () => {
      const done = await oid((await place(await pid('GRC-006'))).orderNumber); await o.post(`/api/owner/orders/${done}/status`, { status: 'processing' }); await o.post(`/api/owner/orders/${done}/status`, { status: 'completed' });
      for (const st of ['processing', 'completed', 'cancelled']) { const r = await o.post(`/api/owner/orders/${done}/status`, { status: st }); assert.equal(r.status, 409, st); assert.equal(r.json.error.code, 'STATUS_NOT_ALLOWED'); }
      const gone = await oid((await place(await pid('GRC-007'))).orderNumber); await o.post(`/api/owner/orders/${gone}/status`, { status: 'cancelled', note: 'Customer request' });
      for (const st of ['processing', 'completed', 'cancelled']) assert.equal((await o.post(`/api/owner/orders/${gone}/status`, { status: st })).status, 409, st);
    });
    it('rejects invalid status values and notes, unknown fields and unknown orders', async () => {
      const id = await oid((await place(await pid('GRC-008'))).orderNumber);
      for (const b of [{ status: 'pending' }, { status: 'shipped' }, { status: 'COMPLETED' }, {}, { status: 'processing', note: 'x'.repeat(256) }, { status: 'processing', total: 0 }, { status: ['processing'] }]) assert.equal((await o.post(`/api/owner/orders/${id}/status`, b)).status, 400, JSON.stringify(b));
      assert.equal((await o.post('/api/owner/orders/999999/status', { status: 'processing' })).status, 404);
      assert.equal((await o.patch(`/api/owner/orders/${id}`, { total: 1 })).status, 404, 'there is no endpoint to edit an order');
      assert.equal((await o.del(`/api/owner/orders/${id}`)).status, 404);
    });
  });

  describe('orders: cancellation restores stock exactly once', () => {
    it('returns the stock once; a repeated cancel is refused and changes nothing', async () => {
      const p = await pid('FTW-001'); const s0 = await stock(p);
      const num = (await place(p, 2)).orderNumber; const id = await oid(num); assert.equal(await stock(p), s0 - 2);
      const r = await o.post(`/api/owner/orders/${id}/status`, { status: 'cancelled', note: 'Customer changed mind' }); assert.equal(r.status, 200); assert.equal(r.json.data.status, 'cancelled'); assert.equal(r.json.data.cancelReason, 'Customer changed mind'); assert.ok(r.json.data.cancelledAt);
      assert.equal(await stock(p), s0);
      for (let i = 0; i < 3; i++) { const d = await o.post(`/api/owner/orders/${id}/status`, { status: 'cancelled' }); assert.equal(d.status, 409); assert.equal(d.json.error.code, 'STATUS_NOT_ALLOWED'); }
      assert.equal(await stock(p), s0, 'stock restored exactly once');
      assert.equal((await q("SELECT COUNT(*) c FROM inventory_movements WHERE order_id=? AND movement_type='order_cancel'", [id]))[0].c, 1);
      assert.equal((await q('SELECT COALESCE(SUM(change_qty),0) n FROM inventory_movements WHERE order_id=?', [id]))[0].n, 0);
    });
    it('can cancel from processing too', async () => {
      const p = await pid('FTW-002'); const s0 = await stock(p); const id = await oid((await place(p)).orderNumber);
      await o.post(`/api/owner/orders/${id}/status`, { status: 'processing' }); assert.equal((await o.post(`/api/owner/orders/${id}/status`, { status: 'cancelled' })).status, 200); assert.equal(await stock(p), s0);
    });
    it('6 simultaneous cancel requests for one order: exactly one succeeds, stock restored once', async () => {
      const p = await pid('FTW-003'); const s0 = await stock(p); const id = await oid((await place(p, 3)).orderNumber);
      const rs = await Promise.all(Array.from({ length: 6 }, () => o.post(`/api/owner/orders/${id}/status`, { status: 'cancelled', note: 'parallel' })));
      assert.equal(rs.filter((r) => r.status === 200).length, 1); assert.equal(rs.filter((r) => r.status === 409).length, 5);
      assert.equal(await stock(p), s0); assert.equal((await q("SELECT COUNT(*) c FROM inventory_movements WHERE order_id=? AND movement_type='order_cancel'", [id]))[0].c, 1);
    });
    it('a status change racing a cancel can never leave stock wrong', async () => {
      const p = await pid('FTW-004'); const s0 = await stock(p); const id = await oid((await place(p)).orderNumber);
      const rs = await Promise.all([o.post(`/api/owner/orders/${id}/status`, { status: 'processing' }), o.post(`/api/owner/orders/${id}/status`, { status: 'cancelled' }), o.post(`/api/owner/orders/${id}/status`, { status: 'cancelled' })]);
      assert.ok(rs.every((r) => [200, 409].includes(r.status))); assert.equal(await stock(p), s0);
    });
  });

  describe('orders: owner-created', () => {
    it('prices the order on the server, tags it as owner-created, reduces stock, and audits it', async () => {
      const p = await pid('ELC-001'); const s0 = await stock(p); const [{ price }] = await q('SELECT price FROM products WHERE id=?', [p]);
      const r = await o.post('/api/owner/orders', { customer: { ...CUST, name: 'Phone-In Customer', phone: '0345-9998887' }, items: [{ productId: p, quantity: 1 }] });
      assert.equal(r.status, 201); assert.equal(r.json.data.createdVia, 'owner'); assert.equal(r.json.data.subtotal, price); assert.equal(await stock(p), s0 - 1);
      assert.equal((await o.post('/api/owner/orders', { customer: CUST, items: [{ productId: p, quantity: 1, price: 1 }] })).status, 400);
      assert.equal((await o.post('/api/owner/orders', { customer: CUST, items: [{ productId: p, quantity: 99999 }] })).status, 409);
      assert.ok((await o.get('/api/owner/audit-logs?action=order.create')).json.data.length >= 1);
    });
  });

  describe('walk-in sales', () => {
    let saleId;
    it('records a sale: server-calculated total, stock reduced, first number continues from S-310', async () => {
      const a = await pid('CLT-007'), b = await pid('CLT-008'); const sa = await stock(a), sb = await stock(b);
      const [pa] = await q('SELECT price FROM products WHERE id=?', [a]), [pb] = await q('SELECT price FROM products WHERE id=?', [b]);
      const r = await o.post('/api/owner/sales', { paymentMethod: 'easypaisa', items: [{ productId: a, quantity: 2 }, { productId: b, quantity: 1 }] });
      assert.equal(r.status, 201); const s = r.json.data; saleId = s.id;
      assert.equal(s.saleNumber, 'S-311'); assert.equal(s.total, 2 * pa.price + pb.price); assert.equal(s.paymentMethod, 'easypaisa'); assert.equal(s.itemCount, 3); assert.equal(s.voided, false); assert.equal(s.items.length, 2);
      assert.equal(await stock(a), sa - 2); assert.equal(await stock(b), sb - 1);
    });
    it('accepts all four payment methods and nothing else', async () => {
      const p = await pid('CLT-009'); await o.post(`/api/owner/inventory/${p}/set`, { quantity: 50, reason: 'Enough stock for the test' });
      for (const m of ['cash', 'easypaisa', 'jazzcash', 'bank_transfer']) assert.equal((await o.post('/api/owner/sales', { paymentMethod: m, items: [{ productId: p, quantity: 1 }] })).status, 201, m);
      for (const m of ['Cash', 'card', 'bitcoin', '', null, 5]) assert.equal((await o.post('/api/owner/sales', { paymentMethod: m, items: [{ productId: p, quantity: 1 }] })).status, 400, String(m));
    });
    it('rejects client prices, bad quantities, bad dates, unavailable products', async () => {
      const p = await pid('CLT-010'); const s0 = await stock(p);
      for (const b of [{ items: [{ productId: p, quantity: 1, price: 1 }] }, { items: [{ productId: p, quantity: 0 }] }, { items: [] }, { items: [{ productId: p, quantity: 1 }], total: 5 }, { items: [{ productId: p, quantity: 1 }], soldAt: '2999-01-01T00:00:00Z' }, { items: [{ productId: p, quantity: 1 }], soldAt: 'yesterday' }, { items: [{ productId: p, quantity: 1 }], soldAt: '2026-11-01T08:30:00' }, { items: [{ productId: p, quantity: 1 }], recordedBy: 5 }])
        assert.equal((await o.post('/api/owner/sales', { paymentMethod: 'cash', ...b })).status, 400, JSON.stringify(b).slice(0, 80));
      assert.equal((await o.post('/api/owner/sales', { paymentMethod: 'cash', items: [{ productId: p, quantity: s0 + 1 }] })).json.error.code, 'INSUFFICIENT_STOCK');
      assert.equal((await o.post('/api/owner/sales', { paymentMethod: 'cash', items: [{ productId: 999999, quantity: 1 }] })).status, 409);
      const future = new Date(Date.now() + 3600_000).toISOString().replace(/\.\d+Z$/, 'Z'); const fr = await o.post('/api/owner/sales', { paymentMethod: 'cash', items: [{ productId: p, quantity: 1 }], soldAt: future }); assert.equal(fr.status, 400); assert.match(fr.json.error.message, /future/i, 'refused by the database rule, not by input shape');
      assert.equal(await stock(p), s0, 'failed sales changed nothing');
    });
    it('accepts a past sale date and files it on that date', async () => {
      const p = await pid('CLT-010'); const r = await o.post('/api/owner/sales', { paymentMethod: 'cash', items: [{ productId: p, quantity: 1 }], soldAt: '2026-11-01T08:30:00Z' });
      assert.equal(r.status, 201); assert.equal(r.json.data.soldAt, '2026-11-01T08:30:00Z');
    });
    it('lists, searches and filters sales; shows one with items; unknown id is 404', async () => {
      const all = await o.get('/api/owner/sales?limit=100'); assert.ok(all.json.meta.total >= 12 + 6);
      assert.equal((await o.get('/api/owner/sales?q=S-311')).json.meta.total, 1);
      assert.ok((await o.get('/api/owner/sales?method=jazzcash')).json.data.every((s) => s.paymentMethod === 'jazzcash'));
      assert.equal((await o.get('/api/owner/sales?from=2000-01-01&to=2000-01-31')).json.meta.total, 0);
      assert.equal((await o.get(`/api/owner/sales/${saleId}`)).json.data.items.length, 2); assert.equal((await o.get('/api/owner/sales/999999')).status, 404);
      for (const bad of ['method=card', 'state=gone', 'from=nope']) assert.equal((await o.get('/api/owner/sales?' + bad)).status, 400, bad);
    });
    it('voiding keeps the sale on record, returns stock exactly once, and refuses repeats', async () => {
      const p = await pid('CLT-011'); const s0 = await stock(p);
      const sale = (await o.post('/api/owner/sales', { paymentMethod: 'cash', items: [{ productId: p, quantity: 2 }] })).json.data; assert.equal(await stock(p), s0 - 2);
      assert.equal((await o.post(`/api/owner/sales/${sale.id}/void`, {})).status, 400); assert.equal((await o.post(`/api/owner/sales/${sale.id}/void`, { reason: 'x' })).status, 400);
      const r = await o.post(`/api/owner/sales/${sale.id}/void`, { reason: 'Customer returned the items' }); assert.equal(r.status, 200); assert.equal(r.json.data.voided, true); assert.equal(r.json.data.voidReason, 'Customer returned the items'); assert.equal(r.json.data.items.length, 1);
      assert.equal(await stock(p), s0);
      for (let i = 0; i < 3; i++) { const d = await o.post(`/api/owner/sales/${sale.id}/void`, { reason: 'again please' }); assert.equal(d.status, 409); assert.equal(d.json.error.code, 'ALREADY_VOIDED'); }
      assert.equal(await stock(p), s0); assert.equal((await q("SELECT COUNT(*) c FROM inventory_movements WHERE sale_id=? AND movement_type='sale_void'", [sale.id]))[0].c, 1);
      assert.equal((await o.get(`/api/owner/sales/${sale.id}`)).status, 200, 'the voided sale is still readable');
      assert.equal((await o.get('/api/owner/sales?state=voided')).json.data.some((s) => s.id === sale.id), true);
      assert.equal((await o.post('/api/owner/sales/999999/void', { reason: 'no such sale' })).status, 404);
      assert.equal((await o.del(`/api/owner/sales/${sale.id}`)).status, 404); assert.equal((await o.patch(`/api/owner/sales/${sale.id}`, { total: 1 })).status, 404);
    });
    it('6 simultaneous voids of one sale: exactly one succeeds, stock restored once', async () => {
      const p = await pid('CLT-011'); const sale = (await o.post('/api/owner/sales', { paymentMethod: 'cash', items: [{ productId: p, quantity: 1 }] })).json.data; const s0 = await stock(p);
      const rs = await Promise.all(Array.from({ length: 6 }, () => o.post(`/api/owner/sales/${sale.id}/void`, { reason: 'parallel void' })));
      assert.equal(rs.filter((r) => r.status === 200).length, 1); assert.equal(rs.filter((r) => r.status === 409).length, 5); assert.equal(await stock(p), s0 + 1);
    });
    it('all stock and money data is still consistent', async () => { assert.deepEqual(await h.integrityProblems(c.db), []); });
  });
});
