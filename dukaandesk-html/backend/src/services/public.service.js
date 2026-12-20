'use strict';
// Everything here runs on the PUBLIC database account: it can read four views and run two procedures, nothing else.
const { callProc } = require('../database/pool');
const { likeContains, pageClause } = require('../utils/sql');
const { toIso } = require('../utils/dates');
const { notFound } = require('../utils/errors');
const { maskPhone } = require('../utils/phone');

const productOut = (r) => ({
  id: r.id, sku: r.sku, name: r.name, category: r.category, categorySlug: r.category_slug, description: r.description || '',
  price: r.price, image: r.image_path, inStock: r.in_stock === 1 || r.in_stock === true, unitsLeft: r.units_left,
});

function publicService({ publicPool }) {
  return {
    async shop() {
      const [rows] = await publicPool.execute('SELECT shop_name, phone, email, address, city, opening_hours, delivery_fee, free_delivery_over, currency FROM v_public_shop');
      const s = rows[0]; if (!s) throw notFound('Shop settings not available');
      return { name: s.shop_name, phone: s.phone, email: s.email, address: s.address, city: s.city, openingHours: s.opening_hours, deliveryFee: s.delivery_fee, freeDeliveryOver: s.free_delivery_over, currency: s.currency };
    },
    async categories() {
      const [rows] = await publicPool.execute('SELECT id, name, slug, cover_image_path FROM v_public_categories ORDER BY sort_order, name');
      return rows.map((c) => ({ id: c.id, name: c.name, slug: c.slug, coverImage: c.cover_image_path }));
    },
    async listProducts({ q, category, page, limit, sort }) {
      const where = []; const params = [];
      if (category) { where.push('category_slug = ?'); params.push(category); }
      if (q) { where.push('(name LIKE ? OR description LIKE ? OR sku LIKE ? OR category LIKE ?)'); const l = likeContains(q); params.push(l, l, l, l); }
      const w = where.length ? ' WHERE ' + where.join(' AND ') : '';
      const order = { name: 'name ASC', price_asc: 'price ASC, name ASC', price_desc: 'price DESC, name ASC', newest: 'id DESC' }[sort];
      const [[{ total }]] = await publicPool.execute(`SELECT COUNT(*) AS total FROM v_public_products${w}`, params);
      const [rows] = await publicPool.execute(`SELECT id, sku, name, category, category_slug, description, price, image_path, in_stock, units_left FROM v_public_products${w} ORDER BY ${order}${pageClause(page, limit)}`, params);
      return { items: rows.map(productOut), total };
    },
    async getProduct(id) {
      const [rows] = await publicPool.execute('SELECT id, sku, name, category, category_slug, description, price, image_path, in_stock, units_left FROM v_public_products WHERE id = ?', [id]);
      if (!rows[0]) throw notFound('Product not found');
      const [imgs] = await publicPool.execute('SELECT path FROM v_public_product_images WHERE product_id = ? ORDER BY sort_order', [id]);
      return { ...productOut(rows[0]), images: imgs.map((i) => i.path) };
    },
    // The database calculates every price, the delivery fee and the totals. We only pass ids and quantities.
    async placeOrder({ customer, items }) {
      const lines = items.map((i) => ({ product_id: i.productId, quantity: i.quantity }));
      const [rs] = await callProc(publicPool, 'sp_place_order', [customer.name, customer.phone, customer.email ?? null, customer.city, customer.address, JSON.stringify(lines)]);
      const r = rs[0];
      return { orderNumber: r.order_number, publicToken: r.public_token, subtotal: r.subtotal, deliveryFee: r.delivery_fee, total: r.total };
    },
    // The buyer sees only the order whose secret token they hold, with a masked phone number.
    async orderByToken(token) {
      // MySQL compares text case-insensitively, so enforce the exact stored form here: 32 LOWERCASE hex characters.
      if (!/^[0-9a-f]{32}$/.test(token)) throw notFound('Order not found');
      const sets = await callProc(publicPool, 'sp_get_order_by_token', [token]);
      const head = sets[0] && sets[0][0];
      if (!head) throw notFound('Order not found');
      return {
        orderNumber: head.order_number, status: head.status, placedAt: toIso(head.placed_at), paymentMethod: head.payment_method,
        customer: { name: head.ship_name, phoneMasked: maskPhone(head.ship_phone), city: head.ship_city, address: head.ship_address },
        items: (sets[1] || []).map((i) => ({ name: i.product_name, sku: i.product_sku, quantity: i.quantity, unitPrice: i.unit_price, lineTotal: i.line_total })),
        subtotal: head.subtotal, deliveryFee: head.delivery_fee, total: head.total,
      };
    },
  };
}
module.exports = { publicService };
