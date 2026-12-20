'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

const CUSTOMER = { name: 'Zainab Fatima', phone: '0345-1234567', city: 'Hyderabad', address: 'Flat 4, Latifabad Unit 8' };
const FORBIDDEN_KEYS = ['cost', 'unitCost', 'password', 'passwordHash', 'password_hash', 'ownerName', 'owner', 'sessionId', 'session', 'auditLog', 'supplier', 'suppliers', 'profit', 'margin', 'reorderLevel', 'quantity', 'stock', 'movements'];
function keysDeep(x, acc = new Set()) { if (Array.isArray(x)) x.forEach((i) => keysDeep(i, acc)); else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { acc.add(k); keysDeep(v, acc); } return acc; }

describe('public storefront API', () => {
  let ctx, api, db;
  before(async () => { ctx = await h.setupSeededApp(); api = ctx.app.api; db = ctx.db; });
  after(async () => { await ctx.teardown(); });
  const q = async (sql, p) => (await db.admin.query(sql, p))[0];
  const stock = async (id) => (await q('SELECT quantity FROM inventory WHERE product_id=?', [id]))[0].quantity;
  const pid = async (sku) => (await q('SELECT id FROM products WHERE sku=?', [sku]))[0].id;

  describe('browsing', () => {
    it('lists active products with paging, and exposes only the public fields', async () => {
      const r = await api('GET', '/api/public/products');
      assert.equal(r.status, 200); assert.equal(r.json.meta.total, 62); assert.equal(r.json.data.length, 24); assert.deepEqual(Object.keys(r.json.meta), ['page', 'limit', 'total']);
      for (const p of r.json.data) assert.deepEqual(Object.keys(p).sort(), ['category', 'categorySlug', 'description', 'id', 'image', 'inStock', 'name', 'price', 'sku', 'unitsLeft']);
    });
    it('never exposes private fields anywhere in public responses', async () => {
      const urls = ['/api/public/products?limit=100', '/api/public/products/1', '/api/public/categories', '/api/public/shop'];
      for (const u of urls) { const r = await api('GET', u); assert.equal(r.status, 200, u); const keys = keysDeep(r.json); for (const f of FORBIDDEN_KEYS) assert.ok(!keys.has(f), `${u} must not contain "${f}"`); }
    });
    it('no public response contains customer data, supplier names, or cost values', async () => {
      const [cust] = await q('SELECT GROUP_CONCAT(phone) p, GROUP_CONCAT(name) n FROM customers');
      const [sup] = await q('SELECT GROUP_CONCAT(name SEPARATOR "|") n FROM suppliers');
      let all = ''; for (const u of ['/api/public/products?limit=100', '/api/public/categories', '/api/public/shop']) all += (await api('GET', u)).text;
      for (const ph of cust.p.split(',')) assert.ok(!all.includes(ph), 'customer phone leaked');
      for (const n of cust.n.split(',')) assert.ok(!all.includes(n), 'customer name leaked');
      for (const n of sup.n.split('|')) assert.ok(!all.includes(n), 'supplier name leaked');
      assert.ok(!all.includes('Imran Qureshi'), 'owner name leaked');   // the shop contact email is public by design (it is shown in the storefront)
    });
    it('category filter, search, sort and paging work', async () => {
      assert.equal((await api('GET', '/api/public/products?category=clothing&limit=100')).json.meta.total, 11);
      const s = await api('GET', '/api/public/products?q=maroon'); assert.ok(s.json.meta.total >= 1); assert.ok(s.json.data.every((p) => /maroon/i.test(p.name + p.description + p.sku + p.category)));
      const asc = (await api('GET', '/api/public/products?sort=price_asc&limit=100')).json.data.map((p) => p.price); assert.deepEqual(asc, [...asc].sort((a, b) => a - b));
      const p2 = await api('GET', '/api/public/products?limit=10&page=2'); assert.equal(p2.json.meta.page, 2); assert.equal(p2.json.data.length, 10);
      assert.equal((await api('GET', '/api/public/products?category=clothing&q=zzzznothing')).json.meta.total, 0);
    });
    it('LIKE wildcards in a search are treated as plain text', async () => {
      // "%" matches only the two products whose text really contains "100%" (if it acted as a wildcard it would match all 62)
      const pct = await api('GET', '/api/public/products?q=' + encodeURIComponent('%')); assert.equal(pct.json.meta.total, 2); assert.ok(pct.json.data.every((p) => (p.name + p.description).includes('%')));
      for (const t of ['_', '\\', '%%', '%_%']) assert.equal((await api('GET', '/api/public/products?q=' + encodeURIComponent(t))).json.meta.total, 0, t);
    });
    it('lists the 7 categories and the public shop details only', async () => {
      assert.equal((await api('GET', '/api/public/categories')).json.data.length, 7);
      const s = (await api('GET', '/api/public/shop')).json.data; assert.deepEqual(Object.keys(s).sort(), ['address', 'city', 'currency', 'deliveryFee', 'email', 'freeDeliveryOver', 'name', 'openingHours', 'phone']);
    });
    it('shows exact stock only when it is low', async () => {
      const id = await pid('CLT-001'); const reorder = (await q('SELECT reorder_level r FROM inventory WHERE product_id=?', [id]))[0].r;
      let p = (await api('GET', `/api/public/products/${id}`)).json.data; assert.equal(p.unitsLeft, (await stock(id)) <= reorder ? await stock(id) : null);
      await db.admin.query("CALL sp_set_stock(?, 2, 'test low', NULL)", [id]); p = (await api('GET', `/api/public/products/${id}`)).json.data; assert.equal(p.unitsLeft, 2); assert.equal(p.inStock, true);
      await db.admin.query("CALL sp_set_stock(?, 40, 'test high', NULL)", [id]); p = (await api('GET', `/api/public/products/${id}`)).json.data; assert.equal(p.unitsLeft, null);
      await db.admin.query("CALL sp_set_stock(?, 0, 'test out', NULL)", [id]); p = (await api('GET', `/api/public/products/${id}`)).json.data; assert.equal(p.inStock, false);
      await db.admin.query("CALL sp_set_stock(?, 14, 'restore', NULL)", [id]);
    });
    it('detail includes images; draft and archived products are invisible (404), not 403', async () => {
      const id = await pid('CLT-002'); const r = await api('GET', `/api/public/products/${id}`); assert.ok(r.json.data.images.length >= 1);
      await db.admin.query("UPDATE products SET status='draft' WHERE id=?", [id]); assert.equal((await api('GET', `/api/public/products/${id}`)).status, 404);
      await db.admin.query("UPDATE products SET status='archived' WHERE id=?", [id]); assert.equal((await api('GET', `/api/public/products/${id}`)).status, 404);
      assert.equal((await api('GET', '/api/public/products?limit=100')).json.meta.total, 61);
      await db.admin.query("UPDATE products SET status='active' WHERE id=?", [id]);
    });
  });

  describe('checkout', () => {
    it('places a COD order; the server calculates prices, fee and total; stock drops', async () => {
      const id = await pid('CLT-001'); const [p] = await q('SELECT price FROM products WHERE id=?', [id]); const s0 = await stock(id);
      const r = await api('POST', '/api/public/orders', { body: { customer: CUSTOMER, items: [{ productId: id, quantity: 1 }] } });
      assert.equal(r.status, 201); const o = r.json.data;
      assert.deepEqual(Object.keys(o).sort(), ['deliveryFee', 'orderNumber', 'publicToken', 'subtotal', 'total']);
      assert.match(o.orderNumber, /^DD-\d+$/); assert.match(o.publicToken, /^[0-9a-f]{32}$/);
      assert.equal(o.subtotal, p.price); assert.equal(o.deliveryFee, p.price >= 5000 ? 0 : 250); assert.equal(o.total, o.subtotal + o.deliveryFee);
      assert.equal(await stock(id), s0 - 1);
      const [row] = await q('SELECT status, payment_method, created_via, ship_phone FROM orders WHERE order_number=?', [o.orderNumber]);
      assert.deepEqual([row.status, row.payment_method, row.created_via, row.ship_phone], ['pending', 'cod', 'storefront', '03451234567']);
      assert.equal((await q('SELECT COUNT(*) c FROM order_status_history h JOIN orders o ON o.id=h.order_id WHERE o.order_number=?', [o.orderNumber]))[0].c, 1);
    });
    it('order numbers continue from the Phase 1 counter without gaps or repeats', async () => {
      const id = await pid('GRC-001'); const nums = [];
      for (let i = 0; i < 3; i++) nums.push((await api('POST', '/api/public/orders', { body: { customer: CUSTOMER, items: [{ productId: id, quantity: 1 }] } })).json.data.orderNumber);
      const n = nums.map((x) => Number(x.slice(3))); assert.equal(n[1], n[0] + 1); assert.equal(n[2], n[1] + 1); assert.ok(n[0] > 1042);
    });
    it('applies the delivery rule: free from Rs. 5,000, otherwise Rs. 250', async () => {
      const cheap = (await q('SELECT id, price FROM products WHERE price < 1500 AND status="active" LIMIT 1'))[0];
      const a = (await api('POST', '/api/public/orders', { body: { customer: CUSTOMER, items: [{ productId: cheap.id, quantity: 1 }] } })).json.data; assert.equal(a.deliveryFee, 250);
      const qty = Math.ceil(5000 / cheap.price); const rich = (await api('POST', '/api/public/orders', { body: { customer: CUSTOMER, items: [{ productId: cheap.id, quantity: qty }] } })); 
      if (rich.status === 201) assert.equal(rich.json.data.deliveryFee, 0); else assert.equal(rich.json.error.code, 'INSUFFICIENT_STOCK');
    });
    it('merges duplicate lines and keeps price snapshots', async () => {
      const id = await pid('ACC-001');
      const r = (await api('POST', '/api/public/orders', { body: { customer: CUSTOMER, items: [{ productId: id, quantity: 1 }, { productId: id, quantity: 2 }] } })).json.data;
      const items = await q('SELECT oi.quantity, oi.unit_price, oi.unit_cost, oi.product_name FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.order_number=?', [r.orderNumber]);
      assert.equal(items.length, 1); assert.equal(items[0].quantity, 3);
      const [prod] = await q('SELECT price, cost, name FROM products WHERE id=?', [id]); assert.deepEqual([items[0].unit_price, items[0].unit_cost, items[0].product_name], [prod.price, prod.cost, prod.name]);
    });
    it('a returning customer is matched by phone and not duplicated', async () => {
      const n = (await q('SELECT COUNT(*) c FROM customers WHERE phone="03451234567"'))[0].c; assert.equal(n, 1);
    });
    it('rejects client-supplied prices, totals, statuses and unknown fields (mass assignment)', async () => {
      const id = await pid('CLT-001'); const before = (await q('SELECT COUNT(*) c FROM orders'))[0].c;
      const bodies = [
        { customer: CUSTOMER, items: [{ productId: id, quantity: 1, price: 1 }] }, { customer: CUSTOMER, items: [{ productId: id, quantity: 1 }], total: 1 },
        { customer: CUSTOMER, items: [{ productId: id, quantity: 1 }], deliveryFee: 0 }, { customer: CUSTOMER, items: [{ productId: id, quantity: 1 }], status: 'completed' },
        { customer: { ...CUSTOMER, isAdmin: true }, items: [{ productId: id, quantity: 1 }] }, { customer: CUSTOMER, items: [{ productId: id, quantity: 1, cost: 0 }] },
        { customer: CUSTOMER, items: [{ productId: id, quantity: 1 }], publicToken: 'a'.repeat(32) }, { customer: CUSTOMER, items: [{ productId: id, quantity: 1 }], orderNumber: 'DD-1' },
      ];
      for (const b of bodies) { const r = await api('POST', '/api/public/orders', { body: b }); assert.equal(r.status, 400, JSON.stringify(b).slice(0, 80)); assert.equal(r.json.error.code, 'VALIDATION_FAILED'); }
      assert.equal((await q('SELECT COUNT(*) c FROM orders'))[0].c, before);
    });
    it('validates customer details and items', async () => {
      const id = await pid('CLT-001');
      const cases = [
        [{ ...CUSTOMER, phone: '12345' }, 1], [{ ...CUSTOMER, phone: '0421-1234567' }, 1], [{ ...CUSTOMER, name: 'Al' }, 1], [{ ...CUSTOMER, city: 'H' }, 1], [{ ...CUSTOMER, address: '1234' }, 1],
        [{ ...CUSTOMER, email: 'not-an-email' }, 1], [{ ...CUSTOMER, address: 'Bad\u0000Address 12' }, 1], [CUSTOMER, 0], [CUSTOMER, -1], [CUSTOMER, 1.5], [CUSTOMER, '2'], [CUSTOMER, 100001],
      ];
      for (const [c, qty] of cases) assert.equal((await api('POST', '/api/public/orders', { body: { customer: c, items: [{ productId: id, quantity: qty }] } })).status, 400, JSON.stringify([c, qty]).slice(0, 90));
      assert.equal((await api('POST', '/api/public/orders', { body: { customer: CUSTOMER, items: [] } })).status, 400);
      assert.equal((await api('POST', '/api/public/orders', { body: { customer: CUSTOMER } })).status, 400);
      assert.equal((await api('POST', '/api/public/orders', { body: { items: [{ productId: id, quantity: 1 }] } })).status, 400);
      assert.equal((await api('POST', '/api/public/orders', { body: { customer: CUSTOMER, items: [{ productId: 'abc', quantity: 1 }] } })).status, 400);
      assert.equal((await api('POST', '/api/public/orders', { body: { customer: CUSTOMER, items: Array.from({ length: 51 }, (_, i) => ({ productId: i + 1, quantity: 1 })) } })).status, 400);
    });
    it('refuses unknown, draft, archived and out-of-stock products with a clear 409 and changes nothing', async () => {
      const id = await pid('CLT-003'); const s0 = await stock(id); const n0 = (await q('SELECT COUNT(*) c FROM orders'))[0].c;
      let r = await api('POST', '/api/public/orders', { body: { customer: CUSTOMER, items: [{ productId: 99999, quantity: 1 }] } }); assert.equal(r.status, 409); assert.equal(r.json.error.code, 'PRODUCT_UNAVAILABLE');
      r = await api('POST', '/api/public/orders', { body: { customer: CUSTOMER, items: [{ productId: id, quantity: s0 + 1 }] } }); assert.equal(r.status, 409); assert.equal(r.json.error.code, 'INSUFFICIENT_STOCK');
      await db.admin.query("UPDATE products SET status='archived' WHERE id=?", [id]);
      r = await api('POST', '/api/public/orders', { body: { customer: CUSTOMER, items: [{ productId: id, quantity: 1 }] } }); assert.equal(r.status, 409);
      await db.admin.query("UPDATE products SET status='active' WHERE id=?", [id]);
      assert.equal(await stock(id), s0); assert.equal((await q('SELECT COUNT(*) c FROM orders'))[0].c, n0);
    });
    it('SQL injection text in customer fields is stored as plain data and harms nothing', async () => {
      const id = await pid('GRC-002'); const evil = "Robert'); DROP TABLE orders;-- ";
      const r = await api('POST', '/api/public/orders', { body: { customer: { ...CUSTOMER, name: evil, address: "x' OR '1'='1' -- 12345" }, items: [{ productId: id, quantity: 1 }] } });
      assert.equal(r.status, 201);
      assert.equal((await q('SELECT COUNT(*) c FROM information_schema.tables WHERE table_schema=? AND table_name="orders"', [db.name]))[0].c, 1);
      assert.equal((await q('SELECT ship_name n FROM orders WHERE order_number=?', [r.json.data.orderNumber]))[0].n, evil.trim());
    });
    it('8 simultaneous orders for 3 units: exactly 3 succeed, stock ends at 0, numbers are unique', async () => {
      const id = await pid('GRC-003'); await db.admin.query("CALL sp_set_stock(?, 3, 'concurrency test', NULL)", [id]);
      const rs = await Promise.all(Array.from({ length: 8 }, (_, i) => api('POST', '/api/public/orders', { body: { customer: { ...CUSTOMER, name: 'Parallel ' + i }, items: [{ productId: id, quantity: 1 }] } })));
      const ok = rs.filter((r) => r.status === 201), no = rs.filter((r) => r.status === 409);
      assert.equal(ok.length, 3); assert.equal(no.length, 5); assert.ok(no.every((r) => r.json.error.code === 'INSUFFICIENT_STOCK'));
      assert.equal(await stock(id), 0); assert.equal(new Set(ok.map((r) => r.json.data.orderNumber)).size, 3);
    });
  });

  describe('order confirmation by secret token', () => {
    let order;
    before(async () => { order = (await api('POST', '/api/public/orders', { body: { customer: CUSTOMER, items: [{ productId: await pid('ACC-002'), quantity: 1 }] } })).json.data; });
    it('shows the buyer their own order, with a masked phone and no internal data', async () => {
      const r = await api('GET', `/api/public/orders/${order.publicToken}`); assert.equal(r.status, 200); const d = r.json.data;
      assert.equal(d.orderNumber, order.orderNumber); assert.equal(d.customer.phoneMasked, '0345****567'); assert.equal(d.status, 'pending'); assert.equal(d.total, order.total);
      assert.ok(!r.text.includes('03451234567'), 'full phone must not appear');
      const keys = keysDeep(r.json); for (const f of ['cost', 'unitCost', 'id', 'customerId', 'publicToken', 'token', 'email']) assert.ok(!keys.has(f), `must not contain ${f}`);
    });
    it('guessable identifiers never work: order number, numeric id, sequential tokens', async () => {
      for (const t of [order.orderNumber, '1', '1043', 'DD-1043', '0'.repeat(32), 'f'.repeat(32)]) { const r = await api('GET', `/api/public/orders/${encodeURIComponent(t)}`); assert.equal(r.status, 404, t); assert.equal(r.json.error.code, 'NOT_FOUND'); }
    });
    it('malformed or manipulated tokens are rejected the same way (404) without leaking anything', async () => {
      const t = order.publicToken;
      for (const bad of [t.toUpperCase(), t.slice(1), t + '0', "' OR '1'='1", t + "' OR 1=1 --", '%00' + t, 'é'.repeat(32), t.replace(/./, '/')]) {
        const r = await api('GET', `/api/public/orders/${encodeURIComponent(bad)}`); assert.ok([404, 400].includes(r.status), `${bad} -> ${r.status}`); assert.ok(!r.text.includes(order.orderNumber));
      }
      assert.equal((await api('GET', `/api/public/orders/${'a'.repeat(65)}`)).status, 400);
    });
    it("one buyer's token never returns another buyer's order", async () => {
      const other = (await api('POST', '/api/public/orders', { body: { customer: { name: 'Other Person', phone: '0300-7654321', city: 'Karachi', address: 'Somewhere Else 99' }, items: [{ productId: await pid('ACC-003'), quantity: 1 }] } })).json.data;
      const a = (await api('GET', `/api/public/orders/${order.publicToken}`)).json.data, b = (await api('GET', `/api/public/orders/${other.publicToken}`)).json.data;
      assert.equal(a.customer.name, 'Zainab Fatima'); assert.equal(b.customer.name, 'Other Person'); assert.notEqual(a.orderNumber, b.orderNumber);
    });
    it('there is no way to change or cancel an order from the public side', async () => {
      const t = order.publicToken;
      for (const [m, u] of [['PATCH', `/api/public/orders/${t}`], ['DELETE', `/api/public/orders/${t}`], ['PUT', `/api/public/orders/${t}`], ['POST', `/api/public/orders/${t}/cancel`], ['POST', `/api/public/orders/${t}/status`], ['POST', `/api/public/orders/${t}`]]) {
        const r = await api(m, u, { body: { status: 'cancelled' } }); assert.ok([404, 405].includes(r.status), `${m} ${u} -> ${r.status}`);
      }
      assert.equal((await q('SELECT status FROM orders WHERE order_number=?', [order.orderNumber]))[0].status, 'pending');
    });
  });

  describe('protocol hygiene', () => {
    it('rejects malformed JSON, wrong content type, oversized bodies', async () => {
      let r = await api('POST', '/api/public/orders', { raw: true, body: '{"customer":', headers: { 'content-type': 'application/json' } }); assert.equal(r.status, 400); assert.equal(r.json.error.code, 'MALFORMED_JSON');
      r = await api('POST', '/api/public/orders', { raw: true, body: 'customer=x', headers: { 'content-type': 'application/x-www-form-urlencoded' } }); assert.equal(r.status, 415);
      r = await api('POST', '/api/public/orders', { raw: true, body: JSON.stringify({ customer: CUSTOMER, items: [], pad: 'x'.repeat(80_000) }), headers: { 'content-type': 'application/json' } }); assert.equal(r.status, 413); assert.equal(r.json.error.code, 'PAYLOAD_TOO_LARGE');
    });
    it('rejects invalid ids and query tricks', async () => {
      for (const id of ['abc', '0', '-1', '1e9', '99999999999999999999', '1;DROP', '1%20OR%201=1']) assert.equal((await api('GET', `/api/public/products/${id}`)).status, 400, id);
      for (const u of ['/api/public/products?page=0', '/api/public/products?limit=101', '/api/public/products?page=1&page=2', '/api/public/products?sort=cost', '/api/public/products?category=A%27%20OR%201=1', '/api/public/products?foo=bar', '/api/public/products?q=' + 'x'.repeat(101)]) assert.equal((await api('GET', u)).status, 400, u);
    });
    it('errors have one safe shape and never reveal internals', async () => {
      const rs = [await api('GET', '/api/public/nope'), await api('GET', '/api/public/products/abc'), await api('POST', '/api/public/orders', { body: {} }), await api('GET', '/no/such/path')];
      for (const r of rs) { assert.ok(r.json.error && r.json.error.code && r.json.error.message && r.json.error.requestId); assert.ok(!/stack|at .*\.js|ER_|sql|mysql|SELECT|node_modules|\/home\//i.test(r.text), r.text.slice(0, 200)); }
    });
    it('public requests never create sessions or set cookies', async () => {
      for (const u of ['/api/public/products', '/api/public/shop', '/api/health']) assert.equal((await api('GET', u)).headers.get('set-cookie'), null);
      assert.equal((await q('SELECT COUNT(*) c FROM sessions'))[0].c, 0);
    });
  });
});
