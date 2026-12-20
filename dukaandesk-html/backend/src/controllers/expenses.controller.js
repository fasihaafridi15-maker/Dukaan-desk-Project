'use strict';
function expensesController({ services }) {
  const s = services.expenses, a = services.audit;
  return {
    list: async (req, res) => { const r = await s.list(req.valid.query); const { page, limit } = req.valid.query; res.json({ data: r.items, meta: { page, limit, total: r.total, totalAmount: r.sum } }); },
    get: async (req, res) => res.json({ data: await s.get(req.valid.params.id) }),
    create: async (req, res) => { const e = await s.create(req.valid.body, req.owner.id); await a.record(req, 'expense.create', 'expense', e.id, { amount: e.amount, category: e.category }); res.status(201).json({ data: e }); },
    update: async (req, res) => { const e = await s.update(req.valid.params.id, req.valid.body); await a.record(req, 'expense.update', 'expense', e.id, { fields: Object.keys(req.valid.body) }); res.json({ data: e }); },
    remove: async (req, res) => { const r = await s.remove(req.valid.params.id); await a.record(req, 'expense.delete', 'expense', r.id); res.json({ data: r }); },
    categories: async (req, res) => res.json({ data: await s.categories() }),
    createCategory: async (req, res) => { const c = await s.createCategory(req.valid.body.name); await a.record(req, 'expense_category.create', 'expense_category', c.id, { name: c.name }); res.status(201).json({ data: c }); },
    updateCategory: async (req, res) => { const c = await s.updateCategory(req.valid.params.id, req.valid.body); await a.record(req, 'expense_category.update', 'expense_category', c.id, { fields: Object.keys(req.valid.body) }); res.json({ data: c }); },
  };
}
module.exports = { expensesController };
