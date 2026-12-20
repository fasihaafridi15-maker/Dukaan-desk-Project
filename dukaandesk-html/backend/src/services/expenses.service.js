'use strict';
const { likeContains, pageClause } = require('../utils/sql');
const { notFound } = require('../utils/errors');
const { toIso } = require('../utils/dates');
const row = (r) => ({ id: r.id, date: r.expense_date, categoryId: r.category_id, category: r.category, isStockPurchase: r.is_stock_purchase === 1, amount: r.amount, description: r.description, purchaseId: r.purchase_id, linkedToPurchase: r.purchase_id !== null, createdAt: toIso(r.created_at) });
const SEL = 'SELECT e.id, e.expense_date, e.category_id, c.name AS category, c.is_stock_purchase, e.amount, e.description, e.purchase_id, e.created_at FROM expenses e JOIN expense_categories c ON c.id = e.category_id';
const catOut = (c) => ({ id: c.id, name: c.name, isStockPurchase: c.is_stock_purchase === 1, isActive: c.is_active === 1 });

function expensesService({ ownerPool }) {
  async function get(id) {
    const [rows] = await ownerPool.execute(`${SEL} WHERE e.id = ?`, [id]);
    if (!rows[0]) throw notFound('Expense not found');
    return row(rows[0]);
  }
  return {
    get,
    async list({ q, categoryId, kind, from, to, page, limit }) {
      const where = []; const params = [];
      if (categoryId) { where.push('e.category_id = ?'); params.push(categoryId); }
      if (kind === 'operating') where.push('c.is_stock_purchase = 0'); else if (kind === 'stock') where.push('c.is_stock_purchase = 1');
      if (q) { where.push('e.description LIKE ?'); params.push(likeContains(q)); }
      if (from) { where.push('e.expense_date >= ?'); params.push(from); }
      if (to) { where.push('e.expense_date <= ?'); params.push(to); }
      const w = where.length ? ' WHERE ' + where.join(' AND ') : '';
      const [[{ total, sum }]] = await ownerPool.execute(`SELECT COUNT(*) AS total, COALESCE(SUM(e.amount),0) AS sum FROM expenses e JOIN expense_categories c ON c.id = e.category_id${w}`, params);
      const [rows] = await ownerPool.execute(`${SEL}${w} ORDER BY e.expense_date DESC, e.id DESC${pageClause(page, limit)}`, params);
      return { items: rows.map(row), total, sum };
    },
    async create(b, ownerId) {
      const [r] = await ownerPool.execute('INSERT INTO expenses (expense_date, category_id, amount, description, created_by) VALUES (?, ?, ?, ?, ?)', [b.date, b.categoryId, b.amount, b.description, ownerId]);
      return get(r.insertId);
    },
    async update(id, b) {
      const map = { date: 'expense_date', categoryId: 'category_id', amount: 'amount', description: 'description' };
      const sets = []; const params = [];
      for (const [k, col] of Object.entries(map)) if (b[k] !== undefined) { sets.push(`${col} = ?`); params.push(b[k]); }
      const [r] = await ownerPool.execute(`UPDATE expenses SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);   // the database refuses edits to purchase-linked expenses
      if (r.affectedRows === 0) throw notFound('Expense not found');
      return get(id);
    },
    async remove(id) {
      const [r] = await ownerPool.execute('DELETE FROM expenses WHERE id = ?', [id]);   // the database refuses deleting purchase-linked expenses
      if (r.affectedRows === 0) throw notFound('Expense not found');
      return { id, deleted: true };
    },
    async categories() { const [rows] = await ownerPool.execute('SELECT id, name, is_stock_purchase, is_active FROM expense_categories ORDER BY name'); return rows.map(catOut); },
    async createCategory(name) {
      const [r] = await ownerPool.execute('INSERT INTO expense_categories (name) VALUES (?)', [name]);   // new categories are always operating (is_stock_purchase cannot be set here)
      const [rows] = await ownerPool.execute('SELECT id, name, is_stock_purchase, is_active FROM expense_categories WHERE id = ?', [r.insertId]); return catOut(rows[0]);
    },
    async updateCategory(id, b) {
      const sets = []; const params = [];
      if (b.name !== undefined) { sets.push('name = ?'); params.push(b.name); }
      if (b.isActive !== undefined) { sets.push('is_active = ?'); params.push(b.isActive ? 1 : 0); }
      const [r] = await ownerPool.execute(`UPDATE expense_categories SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
      if (r.affectedRows === 0) throw notFound('Expense category not found');
      const [rows] = await ownerPool.execute('SELECT id, name, is_stock_purchase, is_active FROM expense_categories WHERE id = ?', [id]); return catOut(rows[0]);
    },
  };
}
module.exports = { expensesService };
