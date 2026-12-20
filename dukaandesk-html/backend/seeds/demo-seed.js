'use strict';
// Loads the Phase 1 demo shop (Al-Noor Collection) into an EMPTY database, in ONE transaction (all or nothing).
//  * products, prices, costs, image paths and reorder levels come straight from js/catalog.js
//  * customers, suppliers, purchases, orders, walk-in sales and expenses come from the Phase 1 demo records
//  * dates keep their Phase 1 meaning ("today", "3 days ago") but are re-based on today in Pakistan
//  * stock history is generated from those real records, and ends exactly at the Phase 1 stock numbers
//  * NO owner account, no password, no token of anyone's is created here
// Corrections made on purpose (the Phase 1 demo data was not consistent):
//  * delivery fee is applied by the real rule (Rs. 250 under Rs. 5,000); Phase 1 had Rs. 0 on every order
//  * PO-102 gets its linked stock-purchase expense (Phase 1 only had expenses for PO-103 and PO-104)
//  * Phase 1 stock-purchase expenses e3/e7 are replaced by those linked expenses (same amounts), so nothing is counted twice
//  * where replaying history would need negative opening stock, an opening balance and a dated count correction are used
const crypto = require('node:crypto');
const { normalizePhone } = require('../src/utils/phone');
const { pkToday, addDays, utcSql } = require('../src/utils/dates');

const METHOD = { Cash: 'cash', Easypaisa: 'easypaisa', JazzCash: 'jazzcash', 'Bank transfer': 'bank_transfer' };
const dayNum = (s) => Math.round(new Date(s + 'T00:00:00Z').getTime() / 86400000);

async function assertEmpty(conn) {
  for (const t of ['products', 'customers', 'suppliers', 'purchases', 'orders', 'sales', 'expenses', 'inventory_movements']) {
    const [[r]] = await conn.query(`SELECT COUNT(*) AS c FROM \`${t}\``);
    if (r.c > 0) throw new Error(`Table "${t}" already has data. The demo seed only runs on an empty shop and will not create duplicates.`);
  }
}

async function seedDemo({ conn, data, now = new Date(), log = () => {} }) {
  await assertEmpty(conn);
  const today = pkToday(now);
  const allDates = [...data.orders, ...data.sales, ...data.purchases, ...data.expenses].map((x) => x.date).sort();
  const p1Today = allDates[allDates.length - 1];
  const rebase = (d) => addDays(today, -(dayNum(p1Today) - dayNum(d)));       // Phase 1 date -> Pakistan date
  const latest = now.getTime() - 5 * 60_000;
  const at = (d, minute = 0, hour = 7) => Math.min(new Date(rebase(d) + 'T00:00:00Z').getTime() + hour * 3600_000 + minute * 60_000, latest);   // 12:00 Pakistan time = 07:00 UTC
  const sql = (ms) => utcSql(new Date(ms));

  await conn.beginTransaction();
  try {
    // ---- shop settings: the row must exist (migration 008). Never overwritten here.
    const [[st]] = await conn.query('SELECT shop_name, delivery_fee, free_delivery_over FROM shop_settings WHERE id = 1');
    if (!st) throw new Error('shop_settings row is missing; run the migrations first');
    if (Number(st.delivery_fee) !== data.shop.deliveryFee || Number(st.free_delivery_over) !== data.shop.freeOver) log(`note: shop_settings delivery rule differs from Phase 1 (left unchanged): ${st.delivery_fee}/${st.free_delivery_over}`);
    const feeRule = { fee: Number(st.delivery_fee), freeOver: Number(st.free_delivery_over) };

    // ---- categories: add the cover photo path (only where empty)
    const byId = new Map(data.products.map((p) => [p.id, p]));
    for (const [cat, pid] of Object.entries(data.categoryCover || {})) {
      const p = byId.get(pid); if (p) await conn.execute('UPDATE categories SET cover_image_path = ? WHERE name = ? AND cover_image_path IS NULL', [p.image, cat]);
    }

    // ---- products (inventory rows are created by a database trigger)
    const prodDb = new Map();
    for (const p of data.products) {
      const [cat] = await conn.execute('SELECT id FROM categories WHERE name = ?', [p.category]);
      if (!cat[0]) throw new Error(`Unknown category in Phase 1 data: ${p.category}`);
      const [r] = await conn.execute('INSERT INTO products (sku, name, category_id, description, price, cost, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [p.sku, p.name, cat[0].id, p.description || null, p.price, p.cost, p.status.toLowerCase(), sql(latest - 60 * 86400_000)]);
      prodDb.set(p.id, { dbId: r.insertId, p });
      const imgs = (p.images && p.images.length ? p.images : [p.image]).filter(Boolean);
      for (const [i, im] of imgs.entries()) await conn.execute('INSERT INTO product_images (product_id, path, sort_order) VALUES (?, ?, ?)', [r.insertId, im, i]);
      await conn.execute('UPDATE inventory SET reorder_level = ? WHERE product_id = ?', [p.reorderAt, r.insertId]);
    }
    const P = (id) => { const x = prodDb.get(id); if (!x) throw new Error(`Phase 1 record refers to unknown product ${id}`); return x; };

    // ---- suppliers, customers
    const supDb = new Map();
    for (const s of data.suppliers) {
      const [r] = await conn.execute('INSERT INTO suppliers (name, contact_person, phone, city, supplies) VALUES (?, ?, ?, ?, ?)', [s.name, s.contact || null, s.phone, s.city || null, s.supplies || null]);
      supDb.set(s.id, r.insertId);
    }
    const firstOrderMs = new Map();
    data.orders.forEach((o) => { const t = at(o.date); if (!firstOrderMs.has(o.customerId) || t < firstOrderMs.get(o.customerId)) firstOrderMs.set(o.customerId, t); });
    const custDb = new Map(); const custInfo = new Map();
    for (const c of data.customers) {
      const phone = normalizePhone(c.phone); if (!phone) throw new Error(`Phase 1 customer ${c.id} has an invalid phone`);
      const [r] = await conn.execute("INSERT INTO customers (name, phone, email, city, address, source, created_at) VALUES (?, ?, ?, ?, ?, 'storefront', ?)",
        [c.name, phone, c.email || null, c.city, c.address, sql(firstOrderMs.get(c.id) || latest - 30 * 86400_000)]);
      custDb.set(c.id, r.insertId); custInfo.set(c.id, { ...c, phone });
    }

    // ---- documents (orders, sales, purchases) + the stock events they cause
    const events = []; let seq = 0;
    const ev = (t, pid, delta, type, extra) => events.push({ t, seq: seq++, pid, delta, type, ...extra });

    const purchases = [...data.purchases].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    const [[cat]] = await conn.query('SELECT MIN(id) AS id FROM expense_categories WHERE is_stock_purchase = 1 AND is_active = 1');
    let nPurchases = 0;
    for (const po of purchases) {
      const total = po.items.reduce((a, i) => a + i.qty * i.cost, 0);
      if (total !== po.total) log(`note: ${po.id} total recomputed from items (${total} vs Phase 1 ${po.total})`);
      const t = at(po.date, 0, 6);
      const [r] = await conn.execute("INSERT INTO purchases (po_number, supplier_id, purchase_date, status, total, created_at) VALUES (?, ?, ?, 'received', ?, ?)", [po.id, supDb.get(po.supplierId), rebase(po.date), total, sql(t)]);
      for (const i of po.items) {
        await conn.execute('INSERT INTO purchase_items (purchase_id, product_id, quantity, unit_cost) VALUES (?, ?, ?, ?)', [r.insertId, P(i.productId).dbId, i.qty, i.cost]);
        ev(t, P(i.productId).dbId, i.qty, 'purchase', { purchase: r.insertId });
      }
      const sname = data.suppliers.find((s) => s.id === po.supplierId).name;
      await conn.execute('INSERT INTO expenses (expense_date, category_id, amount, description, purchase_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', [rebase(po.date), cat.id, total, `${po.id} - ${sname}`.slice(0, 255), r.insertId, sql(t)]);
      nPurchases++;
    }

    const orders = [...data.orders].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    const perDay = new Map(); let nOrders = 0;
    for (const o of orders) {
      const k = perDay.get(o.date) || 0; perDay.set(o.date, k + 1);
      const placed = at(o.date, k * 7);
      const c = custInfo.get(o.customerId); if (!c) throw new Error(`Order ${o.id} refers to unknown customer`);
      const lines = new Map();
      for (const i of o.items) lines.set(i.productId, (lines.get(i.productId) || 0) + i.qty);
      const subtotal = [...lines].reduce((a, [pid, q]) => a + q * P(pid).p.price, 0);
      const fee = subtotal >= feeRule.freeOver ? 0 : feeRule.fee;
      const status = o.status.toLowerCase();
      if (!['pending', 'processing', 'completed', 'cancelled'].includes(status)) throw new Error(`Unknown order status ${o.status}`);
      const processingAt = Math.min(placed + 3600_000, latest), doneAt = Math.min(placed + 26 * 3600_000, latest), cancelAt = Math.min(placed + 3 * 3600_000, latest);
      const [r] = await conn.execute(`INSERT INTO orders (order_number, public_token, customer_id, ship_name, ship_phone, ship_email, ship_city, ship_address, status, payment_method, created_via, subtotal, delivery_fee, total, cancel_reason, placed_at, completed_at, cancelled_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'cod', 'storefront', ?, ?, ?, ?, ?, ?, ?)`,
        [o.id, crypto.randomBytes(16).toString('hex'), custDb.get(o.customerId), c.name, c.phone, c.email || null, c.city, c.address, status, subtotal, fee, subtotal + fee,
          status === 'cancelled' ? 'Cancelled (demo data)' : null, sql(placed), status === 'completed' ? sql(doneAt) : null, status === 'cancelled' ? sql(cancelAt) : null]);
      for (const [pid, q] of lines) {
        const { dbId, p } = P(pid);
        await conn.execute('INSERT INTO order_items (order_id, product_id, product_sku, product_name, quantity, unit_price, unit_cost) VALUES (?, ?, ?, ?, ?, ?, ?)', [r.insertId, dbId, p.sku, p.name, q, p.price, p.cost]);
        ev(placed, dbId, -q, 'order', { order: r.insertId });
        if (status === 'cancelled') ev(cancelAt, dbId, q, 'order_cancel', { order: r.insertId });
      }
      await conn.execute('INSERT INTO order_status_history (order_id, from_status, to_status, created_at) VALUES (?, NULL, ?, ?)', [r.insertId, 'pending', sql(placed)]);
      const path = status === 'pending' ? [] : status === 'processing' ? [['pending', 'processing', processingAt]] : status === 'completed' ? [['pending', 'processing', processingAt], ['processing', 'completed', doneAt]] : [['pending', 'cancelled', cancelAt]];
      for (const [from, to, t] of path) await conn.execute('INSERT INTO order_status_history (order_id, from_status, to_status, note, created_at) VALUES (?, ?, ?, ?, ?)', [r.insertId, from, to, 'Demo data', sql(t)]);
      nOrders++;
    }

    const sales = [...data.sales].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    const perDayS = new Map(); let nSales = 0;
    for (const s of sales) {
      const k = perDayS.get(s.date) || 0; perDayS.set(s.date, k + 1);
      const t = at(s.date, 120 + k * 11, 7);
      const lines = new Map(); for (const i of s.items) lines.set(i.productId, (lines.get(i.productId) || 0) + i.qty);
      const total = [...lines].reduce((a, [pid, q]) => a + q * P(pid).p.price, 0);
      const method = METHOD[s.method]; if (!method) throw new Error(`Unknown payment method ${s.method}`);
      const [r] = await conn.execute('INSERT INTO sales (sale_number, payment_method, total, sold_at, created_at) VALUES (?, ?, ?, ?, ?)', [s.id, method, total, sql(t), sql(t)]);
      for (const [pid, q] of lines) {
        const { dbId, p } = P(pid);
        await conn.execute('INSERT INTO sale_items (sale_id, product_id, product_sku, product_name, quantity, unit_price, unit_cost) VALUES (?, ?, ?, ?, ?, ?, ?)', [r.insertId, dbId, p.sku, p.name, q, p.price, p.cost]);
        ev(t, dbId, -q, 'sale', { sale: r.insertId });
      }
      nSales++;
    }

    // ---- other expenses (the Phase 1 stock-purchase ones are replaced by the linked purchase expenses above)
    let nExpenses = 0;
    for (const e of data.expenses) {
      if (e.category === 'Stock purchase') continue;
      const [c2] = await conn.execute('SELECT id FROM expense_categories WHERE name = ?', [e.category]);
      if (!c2[0]) throw new Error(`Unknown expense category ${e.category}`);
      await conn.execute('INSERT INTO expenses (expense_date, category_id, amount, description, created_at) VALUES (?, ?, ?, ?, ?)', [rebase(e.date), c2[0].id, e.amount, e.description, sql(at(e.date))]);
      nExpenses++;
    }

    // ---- stock ledger: opening balance, then every real event in time order, then a count correction to the Phase 1 stock
    const byPid = new Map(); for (const e of events) { if (!byPid.has(e.pid)) byPid.set(e.pid, []); byPid.get(e.pid).push(e); }
    const startMs = (events.length ? Math.min(...events.map((e) => e.t)) : latest) - 86400_000;
    const timeline = [];
    for (const { dbId, p } of prodDb.values()) {
      const list = (byPid.get(dbId) || []).sort((a, b) => a.t - b.t || a.seq - b.seq);
      let run = 0, minRun = 0; for (const e of list) { run += e.delta; minRun = Math.min(minRun, run); }
      const opening = -minRun; const final = opening + run;
      if (opening > 0) timeline.push({ t: startMs, seq: -1, pid: dbId, delta: opening, type: 'opening', reason: 'Opening stock (demo data)' });
      for (const e of list) timeline.push(e);
      const fix = p.stock - final;
      if (fix !== 0) timeline.push({ t: latest, seq: seq++, pid: dbId, delta: fix, type: 'adjustment', reason: 'Stock count correction (demo data)' });
    }
    timeline.sort((a, b) => a.t - b.t || a.seq - b.seq);
    const stock = new Map([...prodDb.values()].map((x) => [x.dbId, 0]));
    for (const e of timeline) {
      const after = stock.get(e.pid) + e.delta; if (after < 0) throw new Error('internal: negative stock while building the ledger');
      stock.set(e.pid, after);
      await conn.execute('INSERT INTO inventory_movements (product_id, movement_type, change_qty, quantity_after, reason, order_id, sale_id, purchase_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [e.pid, e.type, e.delta, after, e.reason || null, e.order || null, e.sale || null, e.purchase || null, sql(e.t)]);
      await conn.execute('UPDATE inventory SET quantity = ? WHERE product_id = ?', [after, e.pid]);   // the ledger-guard trigger checks this against the row just written
    }

    // ---- number counters must be at or past the highest number used
    const maxNum = (arr, prefix) => Math.max(...arr.map((x) => Number(String(x.id).slice(prefix.length))));
    for (const [name, n] of [['order', maxNum(data.orders, 'DD-')], ['sale', maxNum(data.sales, 'S-')], ['purchase', maxNum(data.purchases, 'PO-')]]) await conn.execute('UPDATE sequences SET last_number = GREATEST(last_number, ?) WHERE name = ?', [n, name]);

    await conn.commit();
    return { products: prodDb.size, customers: custDb.size, suppliers: supDb.size, purchases: nPurchases, orders: nOrders, sales: nSales, expenses: nExpenses + nPurchases, movements: timeline.length };
  } catch (e) { await conn.rollback(); throw e; }
}
module.exports = { seedDemo };
