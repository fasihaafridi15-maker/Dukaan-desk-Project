'use strict';
const { withTransaction } = require('../database/transaction');
const { likeContains, pageClause } = require('../utils/sql');
const { notFound } = require('../utils/errors');
const { toIso } = require('../utils/dates');
const { assertImagesExist } = require('./images');

const COLS = `p.id, p.sku, p.name, p.category_id, c.name AS category, p.description, p.price, p.cost, p.status, i.quantity, i.reorder_level,
  (SELECT pi.path FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order LIMIT 1) AS image, p.created_at, p.updated_at`;
const FROM = 'FROM products p JOIN categories c ON c.id = p.category_id JOIN inventory i ON i.product_id = p.id';
const out = (r) => ({
  id: r.id, sku: r.sku, name: r.name, categoryId: r.category_id, category: r.category, description: r.description || '', price: r.price, cost: r.cost,
  status: r.status, stock: r.quantity, reorderLevel: r.reorder_level, image: r.image, createdAt: toIso(r.created_at), updatedAt: toIso(r.updated_at),
});
const SORT = { name: 'p.name', sku: 'p.sku', price: 'p.price', stock: 'i.quantity', updated: 'p.updated_at' };
const SETTABLE = { sku: 'sku', name: 'name', categoryId: 'category_id', description: 'description', price: 'price', cost: 'cost', status: 'status' };

function productsService({ ownerPool, config }) {
  async function get(id, conn = ownerPool) {
    const [rows] = await conn.execute(`SELECT ${COLS} ${FROM} WHERE p.id = ?`, [id]);
    if (!rows[0]) throw notFound('Product not found');
    const [imgs] = await conn.execute('SELECT path FROM product_images WHERE product_id = ? ORDER BY sort_order', [id]);
    return { ...out(rows[0]), images: imgs.map((i) => i.path) };
  }
  return {
    get,
    async list({ q, categoryId, status, page, limit, sort, dir }) {
      const where = []; const params = [];
      if (categoryId) { where.push('p.category_id = ?'); params.push(categoryId); }
      if (status) { where.push('p.status = ?'); params.push(status); }
      if (q) { const l = likeContains(q); where.push('(p.name LIKE ? OR p.sku LIKE ? OR p.description LIKE ?)'); params.push(l, l, l); }
      const w = where.length ? ' WHERE ' + where.join(' AND ') : '';
      const [[{ total }]] = await ownerPool.execute(`SELECT COUNT(*) AS total ${FROM}${w}`, params);
      const [rows] = await ownerPool.execute(`SELECT ${COLS} ${FROM}${w} ORDER BY ${SORT[sort]} ${dir === 'desc' ? 'DESC' : 'ASC'}, p.id ASC${pageClause(page, limit)}`, params);
      return { items: rows.map(out), total };
    },
    async create(b) {
      if (b.images && b.images.length) await assertImagesExist(b.images, config.frontendRoot);
      const id = await withTransaction(ownerPool, async (conn) => {
        const [r] = await conn.execute('INSERT INTO products (sku, name, category_id, description, price, cost, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [b.sku, b.name, b.categoryId, b.description ?? null, b.price, b.cost, b.status]);
        for (const [i, p] of (b.images || []).entries()) await conn.execute('INSERT INTO product_images (product_id, path, sort_order) VALUES (?, ?, ?)', [r.insertId, p, i]);
        return r.insertId;   // the database trigger created the inventory row (stock 0)
      });
      return get(id);
    },
    async update(id, b) {
      const sets = []; const params = [];
      for (const [k, col] of Object.entries(SETTABLE)) if (b[k] !== undefined) { sets.push(`${col} = ?`); params.push(b[k]); }   // whitelist: nothing else can be written
      const [r] = await ownerPool.execute(`UPDATE products SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
      if (r.affectedRows === 0) throw notFound('Product not found');
      return get(id);
    },
    async archive(id) {
      const [r] = await ownerPool.execute("UPDATE products SET status = 'archived' WHERE id = ?", [id]);
      if (r.affectedRows === 0) throw notFound('Product not found');
      return get(id);
    },
    async setImages(id, paths) {
      await assertImagesExist(paths, config.frontendRoot);
      await withTransaction(ownerPool, async (conn) => {
        const [p] = await conn.execute('SELECT id FROM products WHERE id = ? FOR UPDATE', [id]);
        if (!p[0]) throw notFound('Product not found');
        await conn.execute('DELETE FROM product_images WHERE product_id = ?', [id]);
        for (const [i, path] of paths.entries()) await conn.execute('INSERT INTO product_images (product_id, path, sort_order) VALUES (?, ?, ?)', [id, path, i]);
      });
      return get(id);
    },
  };
}
module.exports = { productsService };
