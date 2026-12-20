#!/usr/bin/env node
'use strict';
// Runs real requests against a DISPOSABLE seeded database and saves the actual responses to docs/api-examples.json.
// Needs the same TEST_DB_* admin settings as the tests. Nothing real is touched.
const fs = require('node:fs');
const path = require('node:path');
const h = require('../tests/helpers');

const trim = (v, depth = 0) => {
  if (Array.isArray(v)) { const out = v.slice(0, 2).map((x) => trim(x, depth + 1)); if (v.length > 2) out.push(`... ${v.length - 2} more`); return out; }
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, trim(x, depth + 1)]));
  return v;
};
(async () => {
  const c = await h.ownerSetup(); const { app, o } = c; const out = [];
  const rec = (title, method, url, body, r, who) => out.push({ title, request: { method, url, auth: who, body: body === undefined ? undefined : body }, status: r.status, response: r.json ? trim(r.json) : r.text.slice(0, 200) });
  const pub = async (title, method, url, body) => { const r = await app.api(method, url, { body }); rec(title, method, url, body, r, 'none (public)'); return r; };
  const own = async (title, method, url, body) => { const r = await o.call(method, url, body); rec(title, method, url, body, r, 'owner session + X-CSRF-Token'); return r; };
  try {
    await pub('List products (public)', 'GET', '/api/public/products?category=clothing&limit=2');
    await pub('One product (public)', 'GET', '/api/public/products/1');
    const order = await pub('Place a COD order', 'POST', '/api/public/orders', { customer: { name: 'Ayesha Khan', phone: '0321-4455667', city: 'Karachi', address: 'Block 7, Gulshan-e-Iqbal' }, items: [{ productId: 1, quantity: 1 }, { productId: 2, quantity: 2 }] });
    await pub('Order rejected: client tries to set a price', 'POST', '/api/public/orders', { customer: { name: 'Ayesha Khan', phone: '0321-4455667', city: 'Karachi', address: 'Block 7, Gulshan-e-Iqbal' }, items: [{ productId: 1, quantity: 1, price: 1 }] });
    await pub('Order confirmation by secret token', 'GET', `/api/public/orders/${order.json.data.publicToken}`);
    await pub('Guessing an order number does not work', 'GET', '/api/public/orders/DD-1043');
    const un = await app.api('GET', '/api/owner/products'); rec('Owner endpoint without a session', 'GET', '/api/owner/products', undefined, un, 'none');
    const id = (await c.q('SELECT id FROM orders WHERE order_number=?', [order.json.data.orderNumber]))[0].id;
    await own('List orders', 'GET', '/api/owner/orders?status=pending&limit=1');
    await own('Cancel an order (stock returns)', 'POST', `/api/owner/orders/${id}/status`, { status: 'cancelled', note: 'Customer changed mind' });
    await own('Cancel again is refused', 'POST', `/api/owner/orders/${id}/status`, { status: 'cancelled' });
    await own('Record a walk-in sale', 'POST', '/api/owner/sales', { paymentMethod: 'cash', items: [{ productId: 3, quantity: 1 }] });
    await own('Stock adjustment below zero is refused', 'POST', '/api/owner/inventory/3/adjust', { delta: -100000, reason: 'Test below zero' });
    await own('Record a supplier purchase', 'POST', '/api/owner/purchases', { supplierId: 1, date: new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10), items: [{ productId: 3, quantity: 5, unitCost: 400 }] });
    await own('Financial summary', 'GET', '/api/owner/reports/summary?from=2020-01-01&to=2099-01-01'.replace('2099-01-01', new Date(Date.now() + 86400_000).toISOString().slice(0, 10)));
    fs.writeFileSync(path.join(__dirname, '..', 'docs', 'api-examples.json'), JSON.stringify(out, null, 2) + '\n');
    console.log(`Captured ${out.length} real examples.`);
  } finally { await c.teardown(); }
})().catch((e) => { console.error(e); process.exit(1); });
