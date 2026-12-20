'use strict';
const { callProc } = require('../database/pool');
const { pageClause } = require('../utils/sql');
const { notFound } = require('../utils/errors');
const { toIso } = require('../utils/dates');
const head = (r) => ({ id: r.id, poNumber: r.po_number, supplierId: r.supplier_id, supplier: r.supplier, date: r.purchase_date, status: r.status, total: r.total, itemCount: r.item_count, expenseId: r.expense_id, createdAt: toIso(r.created_at) });
const SEL = `SELECT p.id, p.po_number, p.supplier_id, s.name AS supplier, p.purchase_date, p.status, p.total, p.created_at,
  (SELECT COALESCE(SUM(quantity),0) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS item_count, (SELECT e.id FROM expenses e WHERE e.purchase_id = p.id) AS expense_id
  FROM purchases p JOIN suppliers s ON s.id = p.supplier_id`;

function purchasesService({ ownerPool }) {
  async function get(id) {
    const [rows] = await ownerPool.execute(`${SEL} WHERE p.id = ?`, [id]);
    if (!rows[0]) throw notFound('Purchase not found');
    const [items] = await ownerPool.execute('SELECT pi.product_id, pr.sku, pr.name, pi.quantity, pi.unit_cost, pi.line_total FROM purchase_items pi JOIN products pr ON pr.id = pi.product_id WHERE pi.purchase_id = ? ORDER BY pi.id', [id]);
    return { ...head(rows[0]), items: items.map((i) => ({ productId: i.product_id, sku: i.sku, name: i.name, quantity: i.quantity, unitCost: i.unit_cost, lineTotal: i.line_total })) };
  }
  return {
    get,
    async list({ supplierId, from, to, page, limit }) {
      const where = []; const params = [];
      if (supplierId) { where.push('p.supplier_id = ?'); params.push(supplierId); }
      if (from) { where.push('p.purchase_date >= ?'); params.push(from); }
      if (to) { where.push('p.purchase_date <= ?'); params.push(to); }
      const w = where.length ? ' WHERE ' + where.join(' AND ') : '';
      const [[{ total }]] = await ownerPool.execute(`SELECT COUNT(*) AS total FROM purchases p${w}`, params);
      const [rows] = await ownerPool.execute(`${SEL}${w} ORDER BY p.purchase_date DESC, p.id DESC${pageClause(page, limit)}`, params);
      return { items: rows.map(head), total };
    },
    // One database transaction: purchase + items + stock increase + ledger rows + the linked "Stock purchase" expense.
    async create({ supplierId, date, items }, ownerId) {
      const lines = items.map((i) => ({ product_id: i.productId, quantity: i.quantity, unit_cost: i.unitCost }));
      const [rs] = await callProc(ownerPool, 'sp_receive_purchase', [supplierId, date, JSON.stringify(lines), ownerId]);
      const [p] = await ownerPool.execute('SELECT id FROM purchases WHERE po_number = ?', [rs[0].po_number]);
      return get(p[0].id);
    },
  };
}
module.exports = { purchasesService };
