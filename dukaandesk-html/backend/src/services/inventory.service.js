'use strict';
const { callProc } = require('../database/pool');
const { likeContains, pageClause } = require('../utils/sql');
const { notFound } = require('../utils/errors');
const { toIso } = require('../utils/dates');

const level = (q, r) => (q === 0 ? 'out' : q <= r ? 'low' : 'ok');
const row = (r) => ({ productId: r.product_id, sku: r.sku, name: r.name, category: r.category, status: r.status, stock: r.quantity, reorderLevel: r.reorder_level, level: level(r.quantity, r.reorder_level), stockValueAtCost: r.stock_value_at_cost, stockValueAtPrice: r.stock_value_at_price });

function inventoryService({ ownerPool }) {
  const BASE = `SELECT p.id AS product_id, p.sku, p.name, c.name AS category, p.status, i.quantity, i.reorder_level,
      i.quantity * p.cost AS stock_value_at_cost, i.quantity * p.price AS stock_value_at_price
    FROM products p JOIN inventory i ON i.product_id = p.id JOIN categories c ON c.id = p.category_id`;
  async function stockOf(productId) {
    const [rows] = await ownerPool.execute('SELECT quantity FROM inventory WHERE product_id = ?', [productId]);
    if (!rows[0]) throw notFound('Product not found');
    return rows[0].quantity;
  }
  return {
    async list({ q, categoryId, level: lv, status, page, limit }) {
      const where = []; const params = [];
      if (status) { where.push('p.status = ?'); params.push(status); } else where.push("p.status <> 'archived'");
      if (categoryId) { where.push('p.category_id = ?'); params.push(categoryId); }
      if (q) { const l = likeContains(q); where.push('(p.name LIKE ? OR p.sku LIKE ?)'); params.push(l, l); }
      if (lv === 'out') where.push('i.quantity = 0'); else if (lv === 'low') where.push('i.quantity > 0 AND i.quantity <= i.reorder_level');
      const w = ' WHERE ' + where.join(' AND ');
      const [[{ total }]] = await ownerPool.execute(`SELECT COUNT(*) AS total FROM products p JOIN inventory i ON i.product_id = p.id${w}`, params);
      const [rows] = await ownerPool.execute(`${BASE}${w} ORDER BY i.quantity ASC, p.name ASC${pageClause(page, limit)}`, params);
      return { items: rows.map(row), total };
    },
    async lowStock() {
      const [rows] = await ownerPool.execute('SELECT product_id, sku, name, category, quantity, reorder_level, level FROM v_low_stock ORDER BY quantity, name');
      return rows.map((r) => ({ productId: r.product_id, sku: r.sku, name: r.name, category: r.category, stock: r.quantity, reorderLevel: r.reorder_level, level: r.level }));
    },
    async movements(productId, { page, limit }) {
      await stockOf(productId);
      const [[{ total }]] = await ownerPool.execute('SELECT COUNT(*) AS total FROM inventory_movements WHERE product_id = ?', [productId]);
      const [rows] = await ownerPool.execute(`SELECT m.id, m.movement_type, m.change_qty, m.quantity_after, m.reason, m.created_at, o.order_number, s.sale_number, pu.po_number, u.display_name AS by_name
        FROM inventory_movements m LEFT JOIN orders o ON o.id = m.order_id LEFT JOIN sales s ON s.id = m.sale_id LEFT JOIN purchases pu ON pu.id = m.purchase_id LEFT JOIN users u ON u.id = m.created_by
        WHERE m.product_id = ? ORDER BY m.id DESC${pageClause(page, limit)}`, [productId]);
      return { total, items: rows.map((r) => ({ id: r.id, type: r.movement_type, change: r.change_qty, stockAfter: r.quantity_after, reason: r.reason, reference: r.order_number || r.sale_number || r.po_number || null, by: r.by_name, at: toIso(r.created_at) })) };
    },
    // Stock numbers change ONLY through these two procedures (each writes a ledger row in the same transaction).
    async adjust(productId, delta, reason, ownerId) {
      const [rs] = await callProc(ownerPool, 'sp_adjust_stock', [productId, delta, reason, ownerId]);
      return { productId, stock: rs[0].quantity };
    },
    async setStock(productId, quantity, reason, ownerId) {
      const [rs] = await callProc(ownerPool, 'sp_set_stock', [productId, quantity, reason, ownerId]);
      return { productId, stock: rs[0].quantity };
    },
    async setReorderLevel(productId, reorderLevel) {
      const [r] = await ownerPool.execute('UPDATE inventory SET reorder_level = ? WHERE product_id = ?', [reorderLevel, productId]);
      if (r.affectedRows === 0) throw notFound('Product not found');
      return { productId, reorderLevel, stock: await stockOf(productId) };
    },
  };
}
module.exports = { inventoryService };
