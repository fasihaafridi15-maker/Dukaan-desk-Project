'use strict';
const { callProc } = require('../database/pool');
const { likeContains, pageClause } = require('../utils/sql');
const { notFound } = require('../utils/errors');
const { toIso, pkRangeToUtc, utcSql } = require('../utils/dates');

const head = (r) => ({ id: r.id, saleNumber: r.sale_number, paymentMethod: r.payment_method, total: r.total, itemCount: r.item_count, soldAt: toIso(r.sold_at), voided: r.voided_at !== null, voidedAt: toIso(r.voided_at), voidReason: r.void_reason, recordedBy: r.by_name });
const COLS = `s.id, s.sale_number, s.payment_method, s.total, s.sold_at, s.voided_at, s.void_reason, u.display_name AS by_name, (SELECT COALESCE(SUM(quantity),0) FROM sale_items si WHERE si.sale_id = s.id) AS item_count`;
const FROM = 'FROM sales s LEFT JOIN users u ON u.id = s.recorded_by';

function salesService({ ownerPool }) {
  async function get(id) {
    const [rows] = await ownerPool.execute(`SELECT ${COLS} ${FROM} WHERE s.id = ?`, [id]);
    if (!rows[0]) throw notFound('Sale not found');
    const [items] = await ownerPool.execute('SELECT product_id, product_sku, product_name, quantity, unit_price, unit_cost, line_total FROM sale_items WHERE sale_id = ? ORDER BY id', [id]);
    return { ...head(rows[0]), items: items.map((i) => ({ productId: i.product_id, sku: i.product_sku, name: i.product_name, quantity: i.quantity, unitPrice: i.unit_price, unitCost: i.unit_cost, lineTotal: i.line_total })) };
  }
  return {
    get,
    async list({ q, method, from, to, state, page, limit }) {
      const where = []; const params = [];
      if (method) { where.push('s.payment_method = ?'); params.push(method); }
      if (q) { where.push('s.sale_number LIKE ?'); params.push(likeContains(q)); }
      if (state === 'live') where.push('s.voided_at IS NULL'); else if (state === 'voided') where.push('s.voided_at IS NOT NULL');
      if (from || to) { const r = pkRangeToUtc(from || '2000-01-01', to || '2999-12-31'); where.push('s.sold_at >= ? AND s.sold_at < ?'); params.push(r.start, r.end); }
      const w = where.length ? ' WHERE ' + where.join(' AND ') : '';
      const [[{ total }]] = await ownerPool.execute(`SELECT COUNT(*) AS total FROM sales s${w}`, params);
      const [rows] = await ownerPool.execute(`SELECT ${COLS} ${FROM}${w} ORDER BY s.sold_at DESC, s.id DESC${pageClause(page, limit)}`, params);
      return { items: rows.map(head), total };
    },
    async create({ paymentMethod, items, soldAt }, ownerId) {
      const lines = items.map((i) => ({ product_id: i.productId, quantity: i.quantity }));
      const [rs] = await callProc(ownerPool, 'sp_record_sale', [paymentMethod, JSON.stringify(lines), soldAt ? utcSql(new Date(soldAt)) : null, ownerId]);
      const [s] = await ownerPool.execute('SELECT id FROM sales WHERE sale_number = ?', [rs[0].sale_number]);
      return get(s[0].id);
    },
    async voidSale(id, reason, ownerId) { await callProc(ownerPool, 'sp_void_sale', [id, ownerId, reason]); return get(id); },
  };
}
module.exports = { salesService };
