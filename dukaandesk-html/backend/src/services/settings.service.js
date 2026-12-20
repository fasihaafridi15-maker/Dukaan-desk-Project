'use strict';
const { toIso } = require('../utils/dates');
const { pageClause } = require('../utils/sql');
const out = (s) => ({ shopName: s.shop_name, ownerName: s.owner_name, phone: s.phone, email: s.email, address: s.address, city: s.city, openingHours: s.opening_hours, deliveryFee: s.delivery_fee, freeDeliveryOver: s.free_delivery_over, currency: s.currency, updatedAt: toIso(s.updated_at) });
const MAP = { shopName: 'shop_name', ownerName: 'owner_name', phone: 'phone', email: 'email', address: 'address', city: 'city', openingHours: 'opening_hours', deliveryFee: 'delivery_fee', freeDeliveryOver: 'free_delivery_over' };
function settingsService({ ownerPool }) {
  async function get() { const [rows] = await ownerPool.execute('SELECT * FROM shop_settings WHERE id = 1'); return out(rows[0]); }
  return {
    get,
    async update(b) {
      const sets = []; const params = [];
      for (const [k, col] of Object.entries(MAP)) if (b[k] !== undefined) { sets.push(`${col} = ?`); params.push(b[k]); }
      await ownerPool.execute(`UPDATE shop_settings SET ${sets.join(', ')} WHERE id = 1`, params);
      return get();
    },
    async auditLogs({ action, page, limit }) {
      const where = action ? ' WHERE a.action = ?' : ''; const params = action ? [action] : [];
      const [[{ total }]] = await ownerPool.execute(`SELECT COUNT(*) AS total FROM audit_logs a${where}`, params);
      const [rows] = await ownerPool.execute(`SELECT a.id, a.action, a.entity_type, a.entity_id, a.details, a.ip_address, a.created_at, u.display_name AS by_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id${where} ORDER BY a.id DESC${pageClause(page, limit)}`, params);
      return { total, items: rows.map((r) => ({ id: r.id, action: r.action, entityType: r.entity_type, entityId: r.entity_id, details: r.details, ip: r.ip_address, by: r.by_name, at: toIso(r.created_at) })) };
    },
  };
}
module.exports = { settingsService };
