'use strict';
// Reports are computed by the database (views + sp_financial_summary from Phase 2A) so the money rules live in one place:
//  * revenue = completed online orders + non-voided walk-in sales (items only, delivery fees separate)
//  * pending/processing orders are "order value", never revenue; cancelled orders and voided sales never count
//  * stock purchases are cash out, not an operating expense: they are excluded from net profit
const { callProc } = require('../database/pool');
const { pkRangeToUtc, pkToday, addDays } = require('../utils/dates');

const monthStart = (d) => d.slice(0, 8) + '01';
function* eachDay(from, to) { for (let d = from; d <= to; d = addDays(d, 1)) yield d; }
const N = (v) => Number(v || 0);

function reportsService({ ownerPool }) {
  const q = async (sql, params = []) => (await ownerPool.execute(sql, params))[0];
  return {
    async summary({ from, to }) {
      const today = pkToday();
      const f = from || monthStart(to || today), t = to || today;
      const [rs] = await callProc(ownerPool, 'sp_financial_summary', [f, t]);
      const s = rs[0];
      const r = pkRangeToUtc(f, t);
      const [[open]] = await ownerPool.execute("SELECT COUNT(*) AS c, COALESCE(SUM(total),0) AS v FROM orders WHERE status IN ('pending','processing')");
      const [[canc]] = await ownerPool.execute("SELECT COUNT(*) AS c, COALESCE(SUM(total),0) AS v FROM orders WHERE status = 'cancelled' AND cancelled_at >= ? AND cancelled_at < ?", [r.start, r.end]);
      return {
        from: f, to: t, currency: 'PKR',
        revenue: { itemsRevenue: s.items_revenue, onlineItemsRevenue: s.online_items_revenue, walkInRevenue: s.walk_in_revenue, deliveryFeesCollected: s.delivery_fees_collected },
        orderValue: { nonCancelledOrderValue: s.non_cancelled_order_value, openOrderValueBookedInPeriod: s.open_order_value, currentOpenOrders: { count: open.c, value: open.v } },
        cancelledOrders: { count: canc.c, value: canc.v },
        profit: { cogs: s.cogs, grossProfit: s.gross_profit, operatingExpenses: s.operating_expenses, netProfit: s.net_profit, netProfitInclDeliveryFees: s.net_profit_incl_delivery_fees },
        cashFlow: { cashIn: s.cash_in, operatingExpenses: s.operating_expenses, stockPurchases: s.stock_purchases, cashOut: s.cash_out, netCashFlow: s.net_cash_flow },
      };
    },
    async dailySales({ from, to }) {
      const r = pkRangeToUtc(from, to);
      const rev = await q(`SELECT business_date d, COUNT(*) n, SUM(items_revenue) items, SUM(CASE WHEN channel='online' THEN items_revenue ELSE 0 END) online, SUM(CASE WHEN channel='walk_in' THEN items_revenue ELSE 0 END) walk, SUM(delivery_fee) fees, SUM(cogs) cogs
        FROM v_revenue_ledger WHERE business_date BETWEEN ? AND ? GROUP BY business_date`, [from, to]);
      const booked = await q('SELECT business_date d, COUNT(*) n, SUM(total) v FROM v_order_value_ledger WHERE business_date BETWEEN ? AND ? GROUP BY business_date', [from, to]);
      const canc = await q("SELECT DATE(DATE_ADD(cancelled_at, INTERVAL 5 HOUR)) d, COUNT(*) n, SUM(total) v FROM orders WHERE status='cancelled' AND cancelled_at >= ? AND cancelled_at < ? GROUP BY d", [r.start, r.end]);
      const m = (rows) => new Map(rows.map((x) => [String(x.d).slice(0, 10), x]));
      const R = m(rev), B = m(booked), C = m(canc);
      return [...eachDay(from, to)].map((d) => {
        const a = R.get(d), b = B.get(d), c = C.get(d);
        return { date: d, completedSales: a ? a.n : 0, itemsRevenue: N(a && a.items), onlineItemsRevenue: N(a && a.online), walkInRevenue: N(a && a.walk), deliveryFees: N(a && a.fees), cogs: N(a && a.cogs), grossProfit: N(a && a.items) - N(a && a.cogs),
          ordersPlaced: b ? b.n : 0, orderValueBooked: N(b && b.v), cancelledOrders: c ? c.n : 0, cancelledValue: N(c && c.v) };
      });
    },
    async monthlySales({ year }) {
      const from = `${year}-01-01`, to = `${year}-12-31`;
      const rev = await q(`SELECT DATE_FORMAT(business_date,'%Y-%m') mth, SUM(items_revenue) items, SUM(CASE WHEN channel='online' THEN items_revenue ELSE 0 END) online, SUM(CASE WHEN channel='walk_in' THEN items_revenue ELSE 0 END) walk, SUM(delivery_fee) fees, SUM(cogs) cogs
        FROM v_revenue_ledger WHERE business_date BETWEEN ? AND ? GROUP BY mth`, [from, to]);
      const booked = await q("SELECT DATE_FORMAT(business_date,'%Y-%m') mth, COUNT(*) n, SUM(total) v FROM v_order_value_ledger WHERE business_date BETWEEN ? AND ? GROUP BY mth", [from, to]);
      const R = new Map(rev.map((x) => [x.mth, x])), B = new Map(booked.map((x) => [x.mth, x]));
      return Array.from({ length: 12 }, (_, i) => {
        const key = `${year}-${String(i + 1).padStart(2, '0')}`; const a = R.get(key), b = B.get(key);
        return { month: key, itemsRevenue: N(a && a.items), onlineItemsRevenue: N(a && a.online), walkInRevenue: N(a && a.walk), deliveryFees: N(a && a.fees), cogs: N(a && a.cogs), grossProfit: N(a && a.items) - N(a && a.cogs), ordersPlaced: b ? b.n : 0, orderValueBooked: N(b && b.v) };
      });
    },
    async orders({ from, to }) {
      const f = from || monthStart(to || pkToday()), t = to || pkToday(); const r = pkRangeToUtc(f, t);
      const rows = await q('SELECT status, COUNT(*) n, COALESCE(SUM(total),0) v FROM orders WHERE placed_at >= ? AND placed_at < ? GROUP BY status', [r.start, r.end]);
      const by = Object.fromEntries(['pending', 'processing', 'completed', 'cancelled'].map((s) => [s, { count: 0, value: 0 }]));
      for (const x of rows) by[x.status] = { count: x.n, value: x.v };
      return { from: f, to: t, byStatus: by };
    },
    async walkIn({ from, to }) {
      const f = from || monthStart(to || pkToday()), t = to || pkToday(); const r = pkRangeToUtc(f, t);
      const live = await q('SELECT payment_method m, COUNT(*) n, SUM(total) v FROM sales WHERE voided_at IS NULL AND sold_at >= ? AND sold_at < ? GROUP BY payment_method ORDER BY payment_method', [r.start, r.end]);
      const [voided] = await q('SELECT COUNT(*) n, COALESCE(SUM(total),0) v FROM sales WHERE voided_at IS NOT NULL AND sold_at >= ? AND sold_at < ?', [r.start, r.end]);
      return { from: f, to: t, byPaymentMethod: live.map((x) => ({ method: x.m, count: x.n, total: x.v })), totalSales: live.reduce((a, x) => a + N(x.n), 0), totalAmount: live.reduce((a, x) => a + N(x.v), 0), voided: { count: voided.n, value: voided.v } };
    },
    async expenses({ from, to }) {
      const f = from || monthStart(to || pkToday()), t = to || pkToday();
      const rows = await q('SELECT category, is_stock_purchase sp, COUNT(*) n, SUM(amount) v FROM v_expense_ledger WHERE business_date BETWEEN ? AND ? GROUP BY category, is_stock_purchase ORDER BY v DESC', [f, t]);
      const operating = rows.filter((x) => x.sp === 0).reduce((a, x) => a + N(x.v), 0), stock = rows.filter((x) => x.sp === 1).reduce((a, x) => a + N(x.v), 0);
      return { from: f, to: t, byCategory: rows.map((x) => ({ category: x.category, isStockPurchase: x.sp === 1, count: x.n, total: N(x.v) })), operatingExpenses: operating, stockPurchases: stock, totalCashOut: operating + stock };
    },
    async inventory() {
      const [s] = await q(`SELECT COUNT(*) products, COALESCE(SUM(quantity),0) units, COALESCE(SUM(stock_value_at_cost),0) at_cost, COALESCE(SUM(stock_value_at_price),0) at_price,
        COALESCE(SUM(quantity = 0),0) out_n, COALESCE(SUM(quantity > 0 AND quantity <= reorder_level),0) low_n FROM v_inventory_valuation WHERE status = 'active'`);
      return { activeProducts: s.products, totalUnits: N(s.units), stockValueAtCost: N(s.at_cost), stockValueAtPrice: N(s.at_price), outOfStock: N(s.out_n), lowStock: N(s.low_n) };
    },
    async lowStock() {
      const rows = await q('SELECT product_id, sku, name, category, quantity, reorder_level, level FROM v_low_stock ORDER BY quantity, name');
      return rows.map((r) => ({ productId: r.product_id, sku: r.sku, name: r.name, category: r.category, stock: r.quantity, reorderLevel: r.reorder_level, level: r.level }));
    },
    async bestSellers({ limit, from, to }) {
      let rows;
      if (!from && !to) {
        rows = await q(`SELECT product_id, sku, name, units_sold, items_revenue, cogs, gross_profit FROM v_best_sellers ORDER BY units_sold DESC, items_revenue DESC, product_id LIMIT ${Number(limit)}`);
      } else {
        const r = pkRangeToUtc(from || '2000-01-01', to || '2999-12-31');
        rows = await q(`SELECT s.product_id, p.sku, p.name, SUM(s.qty) units_sold, SUM(s.rev) items_revenue, SUM(s.cogs) cogs, SUM(s.rev) - SUM(s.cogs) gross_profit FROM (
            SELECT oi.product_id, oi.quantity qty, oi.line_total rev, oi.quantity*oi.unit_cost cogs FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.status='completed' AND o.completed_at >= ? AND o.completed_at < ?
            UNION ALL
            SELECT si.product_id, si.quantity, si.line_total, si.quantity*si.unit_cost FROM sale_items si JOIN sales sa ON sa.id=si.sale_id WHERE sa.voided_at IS NULL AND sa.sold_at >= ? AND sa.sold_at < ?) s
          JOIN products p ON p.id = s.product_id GROUP BY s.product_id, p.sku, p.name ORDER BY units_sold DESC, items_revenue DESC, s.product_id LIMIT ${Number(limit)}`, [r.start, r.end, r.start, r.end]);
      }
      return rows.map((r) => ({ productId: r.product_id, sku: r.sku, name: r.name, unitsSold: N(r.units_sold), itemsRevenue: N(r.items_revenue), cogs: N(r.cogs), grossProfit: N(r.gross_profit) }));
    },
  };
}
module.exports = { reportsService };
