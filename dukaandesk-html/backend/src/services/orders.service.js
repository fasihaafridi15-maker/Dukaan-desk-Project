'use strict';
const { callProc } = require('../database/pool');
const { likeContains, pageClause } = require('../utils/sql');
const { notFound } = require('../utils/errors');
const { toIso, pkRangeToUtc } = require('../utils/dates');

const head = (r) => ({
  id: r.id, orderNumber: r.order_number, status: r.status, customerId: r.customer_id,
  customer: { name: r.ship_name, phone: r.ship_phone, email: r.ship_email, city: r.ship_city, address: r.ship_address },
  paymentMethod: r.payment_method, createdVia: r.created_via, subtotal: r.subtotal, deliveryFee: r.delivery_fee, total: r.total,
  itemCount: r.item_count, cancelReason: r.cancel_reason, placedAt: toIso(r.placed_at), completedAt: toIso(r.completed_at), cancelledAt: toIso(r.cancelled_at),
});
const COLS = `o.id, o.order_number, o.status, o.customer_id, o.ship_name, o.ship_phone, o.ship_email, o.ship_city, o.ship_address, o.payment_method, o.created_via,
  o.subtotal, o.delivery_fee, o.total, o.cancel_reason, o.placed_at, o.completed_at, o.cancelled_at, (SELECT COALESCE(SUM(quantity),0) FROM order_items oi WHERE oi.order_id = o.id) AS item_count`;
const SORT = { newest: 'o.placed_at DESC, o.id DESC', oldest: 'o.placed_at ASC, o.id ASC', total: 'o.total DESC, o.id DESC' };

function ordersService({ ownerPool }) {
  async function get(id) {
    const [rows] = await ownerPool.execute(`SELECT ${COLS} FROM orders o WHERE o.id = ?`, [id]);
    if (!rows[0]) throw notFound('Order not found');
    const [items] = await ownerPool.execute(`SELECT oi.product_id, oi.product_sku, oi.product_name, oi.quantity, oi.unit_price, oi.unit_cost, oi.line_total,
        (SELECT pi.path FROM product_images pi WHERE pi.product_id = oi.product_id ORDER BY pi.sort_order LIMIT 1) AS image
      FROM order_items oi WHERE oi.order_id = ? ORDER BY oi.id`, [id]);
    return { ...head(rows[0]), items: items.map((i) => ({ productId: i.product_id, sku: i.product_sku, name: i.product_name, quantity: i.quantity, unitPrice: i.unit_price, unitCost: i.unit_cost, lineTotal: i.line_total, image: i.image })) };
  }
  return {
    get,
    async list({ status, q, from, to, page, limit, sort }) {
      const where = []; const params = [];
      if (status) { where.push('o.status = ?'); params.push(status); }
      if (q) { const l = likeContains(q); where.push('(o.order_number LIKE ? OR o.ship_name LIKE ? OR o.ship_phone LIKE ?)'); params.push(l, l, l); }
      if (from || to) {
        const r = pkRangeToUtc(from || '2000-01-01', to || '2999-12-31');
        where.push('o.placed_at >= ? AND o.placed_at < ?'); params.push(r.start, r.end);
      }
      const w = where.length ? ' WHERE ' + where.join(' AND ') : '';
      const [[{ total }]] = await ownerPool.execute(`SELECT COUNT(*) AS total FROM orders o${w}`, params);
      const [rows] = await ownerPool.execute(`SELECT ${COLS} FROM orders o${w} ORDER BY ${SORT[sort]}${pageClause(page, limit)}`, params);
      return { items: rows.map(head), total };
    },
    async history(id) {
      const [o] = await ownerPool.execute('SELECT id FROM orders WHERE id = ?', [id]);
      if (!o[0]) throw notFound('Order not found');
      const [rows] = await ownerPool.execute(`SELECT h.from_status, h.to_status, h.note, h.created_at, u.display_name AS by_name FROM order_status_history h LEFT JOIN users u ON u.id = h.changed_by WHERE h.order_id = ? ORDER BY h.id`, [id]);
      return rows.map((r) => ({ from: r.from_status, to: r.to_status, note: r.note, by: r.by_name || 'Customer checkout', at: toIso(r.created_at) }));
    },
    async createForCustomer({ customer, items }, ownerId) {
      const lines = items.map((i) => ({ product_id: i.productId, quantity: i.quantity }));
      const [rs] = await callProc(ownerPool, 'sp_owner_place_order', [customer.name, customer.phone, customer.email ?? null, customer.city, customer.address, JSON.stringify(lines), ownerId]);
      const [o] = await ownerPool.execute('SELECT id FROM orders WHERE order_number = ?', [rs[0].order_number]);
      return get(o[0].id);
    },
    async changeStatus(id, status, note, ownerId) {
      await callProc(ownerPool, 'sp_change_order_status', [id, status, ownerId, note ?? null]);
      return get(id);
    },
  };
}
module.exports = { ordersService };
