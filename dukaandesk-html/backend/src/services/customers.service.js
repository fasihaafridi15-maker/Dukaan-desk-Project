'use strict';
const { likeContains, pageClause } = require('../utils/sql');
const { notFound } = require('../utils/errors');
const { toIso } = require('../utils/dates');
const row = (r) => ({ id: r.id, name: r.name, phone: r.phone, email: r.email, city: r.city, address: r.address, source: r.source, orderCount: r.order_count, completedSpend: r.spend, lastOrderAt: toIso(r.last_order), createdAt: toIso(r.created_at) });
const SEL = `SELECT c.id, c.name, c.phone, c.email, c.city, c.address, c.source, c.created_at,
  (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id) AS order_count,
  (SELECT COALESCE(SUM(o.total),0) FROM orders o WHERE o.customer_id = c.id AND o.status = 'completed') AS spend,
  (SELECT MAX(o.placed_at) FROM orders o WHERE o.customer_id = c.id) AS last_order FROM customers c`;

function customersService({ ownerPool }) {
  async function get(id) {
    const [rows] = await ownerPool.execute(`${SEL} WHERE c.id = ?`, [id]);
    if (!rows[0]) throw notFound('Customer not found');
    return row(rows[0]);
  }
  return {
    get,
    async list({ q, city, page, limit }) {
      const where = []; const params = [];
      if (city) { where.push('c.city = ?'); params.push(city); }
      if (q) { const l = likeContains(q); where.push('(c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ?)'); params.push(l, l, l); }
      const w = where.length ? ' WHERE ' + where.join(' AND ') : '';
      const [[{ total }]] = await ownerPool.execute(`SELECT COUNT(*) AS total FROM customers c${w}`, params);
      const [rows] = await ownerPool.execute(`${SEL}${w} ORDER BY c.name ASC, c.id ASC${pageClause(page, limit)}`, params);
      return { items: rows.map(row), total };
    },
    async orders(id, { page, limit }) {
      await get(id);
      const [[{ total }]] = await ownerPool.execute('SELECT COUNT(*) AS total FROM orders WHERE customer_id = ?', [id]);
      const [rows] = await ownerPool.execute(`SELECT id, order_number, status, total, placed_at FROM orders WHERE customer_id = ? ORDER BY placed_at DESC, id DESC${pageClause(page, limit)}`, [id]);
      return { total, items: rows.map((o) => ({ id: o.id, orderNumber: o.order_number, status: o.status, total: o.total, placedAt: toIso(o.placed_at) })) };
    },
    async update(id, b) {
      const map = { name: 'name', email: 'email', city: 'city', address: 'address' };
      const sets = []; const params = [];
      for (const [k, col] of Object.entries(map)) if (b[k] !== undefined) { sets.push(`${col} = ?`); params.push(b[k]); }
      const [r] = await ownerPool.execute(`UPDATE customers SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);   // phone is the customer's identity and is not editable here
      if (r.affectedRows === 0) throw notFound('Customer not found');
      return get(id);
    },
  };
}
module.exports = { customersService };
