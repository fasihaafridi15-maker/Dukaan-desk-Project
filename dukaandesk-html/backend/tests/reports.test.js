'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const { pkToday, addDays } = require('../src/utils/dates');
const { loadPhase1 } = require('../seeds/phase1-data');

const BUYER = (n) => ({ name: 'Report Buyer ' + n, phone: '030011100' + String(n).padStart(2, '0'), city: 'Karachi', address: 'Report Street ' + n });

describe('reports: hand-computed scenario (pending, cancelled, voided, stock purchases, delivery fees)', () => {
  let c, o, q, api; let day; let FROM, TO;
  before(async () => {
    c = await h.ownerSetup({}, { seed: false }); o = c.o; q = c.q; api = c.app.api; day = pkToday(); FROM = addDays(day, -1); TO = addDays(day, 1);
    await c.db.admin.query(`INSERT INTO suppliers (id, name, phone) VALUES (1, 'Report Supplier', '0300-1112223');
      INSERT INTO products (id, sku, name, category_id, price, cost, status) VALUES (1,'RPT-001','Lawn Suit',1,3000,1800,'active'),(2,'RPT-002','Sandal',2,2500,1500,'active'),(3,'RPT-003','Lipstick',4,800,400,'active')`.split(';\n').join(';')).catch(async () => {
      for (const s of ["INSERT INTO suppliers (id, name, phone) VALUES (1, 'Report Supplier', '0300-1112223')", "INSERT INTO products (id, sku, name, category_id, price, cost, status) VALUES (1,'RPT-001','Lawn Suit',1,3000,1800,'active'),(2,'RPT-002','Sandal',2,2500,1500,'active'),(3,'RPT-003','Lipstick',4,800,400,'active')"]) await c.db.admin.query(s);
    });
    for (const p of [1, 2, 3]) await c.db.admin.query("CALL sp_set_stock(?, 10, 'Opening stock', NULL)", [p]);
    const place = async (n, productId) => (await api('POST', '/api/public/orders', { body: { customer: BUYER(n), items: [{ productId, quantity: 1 }] } })).json.data.orderNumber;
    const A = await place(1, 1), B = await place(2, 2), C3 = await place(3, 3);   // totals: A 3250, B 2750, C 1050 (each pays Rs. 250 delivery)
    const id = async (n) => (await q('SELECT id FROM orders WHERE order_number=?', [n]))[0].id;
    await o.post(`/api/owner/orders/${await id(A)}/status`, { status: 'processing' }); await o.post(`/api/owner/orders/${await id(A)}/status`, { status: 'completed' });   // A completed
    await o.post(`/api/owner/orders/${await id(C3)}/status`, { status: 'cancelled', note: 'test' });                                                                         // C cancelled; B stays pending
    await o.post('/api/owner/sales', { paymentMethod: 'cash', items: [{ productId: 3, quantity: 2 }] });                                                                       // D: 1600
    const E = (await o.post('/api/owner/sales', { paymentMethod: 'easypaisa', items: [{ productId: 1, quantity: 1 }] })).json.data;                                           // E: 3000 ...
    await o.post(`/api/owner/sales/${E.id}/void`, { reason: 'Customer returned it' });                                                                                         // ... voided
    const r = await o.post('/api/owner/purchases', { supplierId: 1, date: day, items: [{ productId: 2, quantity: 5, unitCost: 1000 }] }); assert.equal(r.status, 201);          // stock purchase 5000
    const cat = async (n) => (await q('SELECT id FROM expense_categories WHERE name=?', [n]))[0].id;
    await o.post('/api/owner/expenses', { date: day, categoryId: await cat('Rent'), amount: 10000, description: 'Shop rent' });
    await o.post('/api/owner/expenses', { date: day, categoryId: await cat('Electricity'), amount: 2000, description: 'Electricity bill' });
  });
  after(async () => { await c.teardown(); });

  it('summary: every figure matches the hand calculation', async () => {
    const r = await o.get(`/api/owner/reports/summary?from=${FROM}&to=${TO}`); assert.equal(r.status, 200); const d = r.json.data;
    assert.deepEqual(d.revenue, { itemsRevenue: 4600, onlineItemsRevenue: 3000, walkInRevenue: 1600, deliveryFeesCollected: 250 });
    assert.deepEqual(d.orderValue, { nonCancelledOrderValue: 6000, openOrderValueBookedInPeriod: 2750, currentOpenOrders: { count: 1, value: 2750 } });
    assert.deepEqual(d.cancelledOrders, { count: 1, value: 1050 });
    assert.deepEqual(d.profit, { cogs: 2600, grossProfit: 2000, operatingExpenses: 12000, netProfit: -10000, netProfitInclDeliveryFees: -9750 });
    assert.deepEqual(d.cashFlow, { cashIn: 4850, operatingExpenses: 12000, stockPurchases: 5000, cashOut: 17000, netCashFlow: -12150 });
  });
  it('a pending order is NOT revenue; a cancelled order is NOT revenue; a voided sale is NOT revenue', async () => {
    const d = (await o.get(`/api/owner/reports/summary?from=${FROM}&to=${TO}`)).json.data;
    assert.notEqual(d.revenue.itemsRevenue, 4600 + 2500, 'pending order B (2,500) must not be counted'); assert.notEqual(d.revenue.itemsRevenue, 4600 + 800, 'cancelled order C must not be counted'); assert.notEqual(d.revenue.itemsRevenue, 4600 + 3000, 'voided sale E must not be counted');
    assert.equal(d.revenue.itemsRevenue, 3000 + 1600);
  });
  it('the stock purchase is cash out but is NOT subtracted from profit', async () => {
    const d = (await o.get(`/api/owner/reports/summary?from=${FROM}&to=${TO}`)).json.data;
    assert.equal(d.profit.netProfit, d.profit.grossProfit - 12000); assert.equal(d.cashFlow.stockPurchases, 5000); assert.equal(d.cashFlow.cashOut, 12000 + 5000);
  });
  it('delivery fees are reported separately from item revenue', async () => {
    const d = (await o.get(`/api/owner/reports/summary?from=${FROM}&to=${TO}`)).json.data; assert.equal(d.revenue.deliveryFeesCollected, 250); assert.equal(d.revenue.itemsRevenue, 4600);
  });
  it('a range with no activity reports zeros', async () => {
    const d = (await o.get('/api/owner/reports/summary?from=2020-01-01&to=2020-01-31')).json.data; assert.equal(d.revenue.itemsRevenue, 0); assert.equal(d.profit.netProfit, 0); assert.equal(d.cashFlow.netCashFlow, 0);
  });
  it('defaults to the current month when no dates are given', async () => {
    const d = (await o.get('/api/owner/reports/summary')).json.data; assert.equal(d.to, day); assert.equal(d.from, day.slice(0, 8) + '01');
    if (day.slice(0, 7) === addDays(day, -1).slice(0, 7)) assert.equal(d.revenue.itemsRevenue, 4600);
  });
  it('daily sales: one row per day, totals agree with the summary', async () => {
    const r = await o.get(`/api/owner/reports/daily-sales?from=${FROM}&to=${TO}`); assert.equal(r.status, 200); assert.equal(r.json.data.length, 3);
    const sum = (k) => r.json.data.reduce((a, x) => a + x[k], 0);
    assert.equal(sum('itemsRevenue'), 4600); assert.equal(sum('walkInRevenue'), 1600); assert.equal(sum('onlineItemsRevenue'), 3000); assert.equal(sum('deliveryFees'), 250); assert.equal(sum('cogs'), 2600); assert.equal(sum('grossProfit'), 2000);
    assert.equal(sum('ordersPlaced'), 2); assert.equal(sum('orderValueBooked'), 6000); assert.equal(sum('cancelledOrders'), 1); assert.equal(sum('cancelledValue'), 1050);
    assert.deepEqual(r.json.data.map((x) => x.date), [FROM, day, TO]);
  });
  it('monthly sales: twelve rows, the current month holds the figures', async () => {
    const year = day.slice(0, 4); const r = await o.get(`/api/owner/reports/monthly-sales?year=${year}`); assert.equal(r.json.data.length, 12);
    assert.equal(r.json.data.reduce((a, m) => a + m.itemsRevenue, 0), 4600); const m = r.json.data.find((x) => x.month === day.slice(0, 7)); assert.equal(m.itemsRevenue, 4600); assert.equal(m.orderValueBooked, 6000); assert.equal(m.ordersPlaced, 2);
  });
  it('orders report: counts and values by status; pending value is shown but is not revenue', async () => {
    const d = (await o.get(`/api/owner/reports/orders?from=${FROM}&to=${TO}`)).json.data;
    assert.deepEqual(d.byStatus, { pending: { count: 1, value: 2750 }, processing: { count: 0, value: 0 }, completed: { count: 1, value: 3250 }, cancelled: { count: 1, value: 1050 } });
  });
  it('walk-in report: voided sales are excluded from totals and shown separately', async () => {
    const d = (await o.get(`/api/owner/reports/walk-in-sales?from=${FROM}&to=${TO}`)).json.data;
    assert.deepEqual(d.byPaymentMethod, [{ method: 'cash', count: 1, total: 1600 }]); assert.equal(d.totalSales, 1); assert.equal(d.totalAmount, 1600); assert.deepEqual(d.voided, { count: 1, value: 3000 });
  });
  it('expense report: categories, operating vs stock purchases', async () => {
    const d = (await o.get(`/api/owner/reports/expenses?from=${FROM}&to=${TO}`)).json.data;
    assert.deepEqual(d.byCategory.map((x) => [x.category, x.total, x.isStockPurchase]).sort(), [['Electricity', 2000, false], ['Rent', 10000, false], ['Stock purchase', 5000, true]]);
    assert.deepEqual([d.operatingExpenses, d.stockPurchases, d.totalCashOut], [12000, 5000, 17000]);
  });
  it('inventory summary and low-stock list', async () => {
    let d = (await o.get('/api/owner/reports/inventory')).json.data; assert.deepEqual(d, { activeProducts: 3, totalUnits: 31, stockValueAtCost: 40400, stockValueAtPrice: 68400, outOfStock: 0, lowStock: 0 });
    assert.deepEqual((await o.get('/api/owner/reports/low-stock')).json.data, []);
    await o.patch('/api/owner/inventory/3/reorder-level', { reorderLevel: 10 });
    const low = (await o.get('/api/owner/reports/low-stock')).json.data; assert.deepEqual(low.map((x) => [x.sku, x.stock, x.level]), [['RPT-003', 8, 'low']]);
    d = (await o.get('/api/owner/reports/inventory')).json.data; assert.equal(d.lowStock, 1);
  });
  it('best sellers use completed orders and live walk-in sales only', async () => {
    const all = (await o.get('/api/owner/reports/best-sellers')).json.data;
    assert.deepEqual(all.map((x) => [x.sku, x.unitsSold, x.itemsRevenue, x.cogs, x.grossProfit]), [['RPT-003', 2, 1600, 800, 800], ['RPT-001', 1, 3000, 1800, 1200]]);
    assert.deepEqual((await o.get(`/api/owner/reports/best-sellers?from=${FROM}&to=${TO}&limit=1`)).json.data.map((x) => x.sku), ['RPT-003']);
    assert.deepEqual((await o.get('/api/owner/reports/best-sellers?from=2020-01-01&to=2020-02-01')).json.data, []);
  });
  it('validates report parameters', async () => {
    for (const u of ['summary?from=2026-12-10&to=2026-12-01', 'summary?from=bad', 'summary?x=1', 'daily-sales', `daily-sales?from=2026-01-01&to=2026-12-31`, 'daily-sales?from=2026-12-02&to=2026-12-01', 'monthly-sales?year=26', 'monthly-sales', 'monthly-sales?year=2026;DROP', 'best-sellers?limit=0', 'best-sellers?limit=51', 'orders?from=2026-02-30', 'inventory?x=1', "walk-in-sales?from=2026-01-01' OR 1=1"]) assert.equal((await o.get('/api/owner/reports/' + u)).status, 400, u);
    assert.equal((await o.get('/api/owner/reports/summary?from=2000-01-01&to=2026-12-31')).status, 400, 'over 3660 days refused by the database rule');
  });
  it('all data stays consistent', async () => { assert.deepEqual(await h.integrityProblems(c.db), []); });
});

describe('reports: the seeded demo shop agrees with figures recomputed from the Phase 1 data', () => {
  let c, o, p1; before(async () => { c = await h.ownerSetup(); o = c.o; p1 = loadPhase1(h.PROJECT); }); after(async () => { await c.teardown(); });
  it('summary over the whole history', async () => {
    const price = (id) => p1.products.find((p) => p.id === id).price, cost = (id) => p1.products.find((p) => p.id === id).cost;
    const sub = (o2) => o2.items.reduce((a, i) => a + i.qty * price(i.productId), 0), fee = (s) => (s >= 5000 ? 0 : 250);
    const done = p1.orders.filter((x) => x.status === 'Completed'), alive = p1.orders.filter((x) => x.status !== 'Cancelled'), open = p1.orders.filter((x) => ['Pending', 'Processing'].includes(x.status));
    const onlineRev = done.reduce((a, x) => a + sub(x), 0), walk = p1.sales.reduce((a, s) => a + s.items.reduce((b, i) => b + i.qty * price(i.productId), 0), 0);
    const cogs = done.reduce((a, x) => a + x.items.reduce((b, i) => b + i.qty * cost(i.productId), 0), 0) + p1.sales.reduce((a, s) => a + s.items.reduce((b, i) => b + i.qty * cost(i.productId), 0), 0);
    const opex = p1.expenses.filter((e) => e.category !== 'Stock purchase').reduce((a, e) => a + e.amount, 0), stockBuy = p1.purchases.reduce((a, p) => a + p.total, 0);
    const d = (await o.get('/api/owner/reports/summary?from=2020-01-01&to=' + addDays(pkToday(), 1))).json.data;
    assert.equal(d.revenue.onlineItemsRevenue, onlineRev); assert.equal(d.revenue.walkInRevenue, walk); assert.equal(d.revenue.itemsRevenue, onlineRev + walk);
    assert.equal(d.revenue.deliveryFeesCollected, done.reduce((a, x) => a + fee(sub(x)), 0)); assert.equal(d.profit.cogs, cogs); assert.equal(d.profit.grossProfit, onlineRev + walk - cogs);
    assert.equal(d.profit.operatingExpenses, opex); assert.equal(d.cashFlow.stockPurchases, stockBuy); assert.equal(d.profit.netProfit, onlineRev + walk - cogs - opex);
    assert.equal(d.orderValue.nonCancelledOrderValue, alive.reduce((a, x) => a + sub(x) + fee(sub(x)), 0));
    assert.equal(d.orderValue.currentOpenOrders.count, open.length); assert.equal(d.orderValue.currentOpenOrders.value, open.reduce((a, x) => a + sub(x) + fee(sub(x)), 0));
    assert.equal(d.cancelledOrders.count, p1.orders.filter((x) => x.status === 'Cancelled').length);
    assert.equal(d.cashFlow.cashIn, done.reduce((a, x) => a + sub(x) + fee(sub(x)), 0) + walk); assert.equal(d.cashFlow.cashOut, opex + stockBuy);
  });
});
