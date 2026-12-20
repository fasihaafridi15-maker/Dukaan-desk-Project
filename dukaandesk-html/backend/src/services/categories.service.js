'use strict';
const { notFound } = require('../utils/errors');
const { toIso } = require('../utils/dates');
const { assertImagesExist } = require('./images');
const out = (r) => ({ id: r.id, name: r.name, slug: r.slug, coverImage: r.cover_image_path, sortOrder: r.sort_order, isActive: r.is_active === 1, productCount: r.product_count, createdAt: toIso(r.created_at) });
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const SETTABLE = { name: 'name', slug: 'slug', coverImagePath: 'cover_image_path', sortOrder: 'sort_order', isActive: 'is_active' };

function categoriesService({ ownerPool, config }) {
  async function get(id) {
    const [rows] = await ownerPool.execute('SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count FROM categories c WHERE c.id = ?', [id]);
    if (!rows[0]) throw notFound('Category not found');
    return out(rows[0]);
  }
  return {
    async list() {
      const [rows] = await ownerPool.execute('SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count FROM categories c ORDER BY c.sort_order, c.name');
      return rows.map(out);
    },
    async create(b) {
      if (b.coverImagePath) await assertImagesExist([b.coverImagePath], config.frontendRoot);
      const [r] = await ownerPool.execute('INSERT INTO categories (name, slug, cover_image_path, sort_order) VALUES (?, ?, ?, ?)', [b.name, b.slug || slugify(b.name), b.coverImagePath ?? null, b.sortOrder ?? 0]);
      return get(r.insertId);
    },
    async update(id, b) {
      if (b.coverImagePath) await assertImagesExist([b.coverImagePath], config.frontendRoot);
      const sets = []; const params = [];
      for (const [k, col] of Object.entries(SETTABLE)) if (b[k] !== undefined) { sets.push(`${col} = ?`); params.push(k === 'isActive' ? (b[k] ? 1 : 0) : b[k]); }
      const [r] = await ownerPool.execute(`UPDATE categories SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
      if (r.affectedRows === 0) throw notFound('Category not found');
      return get(id);
    },
  };
}
module.exports = { categoriesService };
