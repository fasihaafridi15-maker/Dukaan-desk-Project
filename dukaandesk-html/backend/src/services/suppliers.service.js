'use strict';
const { likeContains, pageClause } = require('../utils/sql');
const { notFound } = require('../utils/errors');
const { toIso } = require('../utils/dates');
const row = (r) => ({ id: r.id, name: r.name, contactPerson: r.contact_person, phone: r.phone, email: r.email, city: r.city, address: r.address, supplies: r.supplies, isActive: r.is_active === 1, purchaseCount: r.purchase_count, purchaseTotal: r.purchase_total, createdAt: toIso(r.created_at) });
const SEL = `SELECT s.*, (SELECT COUNT(*) FROM purchases p WHERE p.supplier_id = s.id) AS purchase_count, (SELECT COALESCE(SUM(p.total),0) FROM purchases p WHERE p.supplier_id = s.id) AS purchase_total FROM suppliers s`;
const MAP = { name: 'name', contactPerson: 'contact_person', phone: 'phone', email: 'email', city: 'city', address: 'address', supplies: 'supplies', isActive: 'is_active' };

function suppliersService({ ownerPool }) {
  async function get(id) {
    const [rows] = await ownerPool.execute(`${SEL} WHERE s.id = ?`, [id]);
    if (!rows[0]) throw notFound('Supplier not found');
    return row(rows[0]);
  }
  return {
    get,
    async list({ q, active, page, limit }) {
      const where = []; const params = [];
      if (active !== undefined) { where.push('s.is_active = ?'); params.push(active ? 1 : 0); }
      if (q) { const l = likeContains(q); where.push('(s.name LIKE ? OR s.contact_person LIKE ? OR s.phone LIKE ? OR s.supplies LIKE ?)'); params.push(l, l, l, l); }
      const w = where.length ? ' WHERE ' + where.join(' AND ') : '';
      const [[{ total }]] = await ownerPool.execute(`SELECT COUNT(*) AS total FROM suppliers s${w}`, params);
      const [rows] = await ownerPool.execute(`${SEL}${w} ORDER BY s.name ASC${pageClause(page, limit)}`, params);
      return { items: rows.map(row), total };
    },
    async create(b) {
      const [r] = await ownerPool.execute('INSERT INTO suppliers (name, contact_person, phone, email, city, address, supplies) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [b.name, b.contactPerson ?? null, b.phone, b.email ?? null, b.city ?? null, b.address ?? null, b.supplies ?? null]);
      return get(r.insertId);
    },
    async update(id, b) {
      const sets = []; const params = [];
      for (const [k, col] of Object.entries(MAP)) if (b[k] !== undefined) { sets.push(`${col} = ?`); params.push(k === 'isActive' ? (b[k] ? 1 : 0) : b[k]); }
      const [r] = await ownerPool.execute(`UPDATE suppliers SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
      if (r.affectedRows === 0) throw notFound('Supplier not found');
      return get(id);
    },
  };
}
module.exports = { suppliersService };
