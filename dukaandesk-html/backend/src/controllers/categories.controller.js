'use strict';
function categoriesController({ services }) {
  const s = services.categories, a = services.audit;
  return {
    list: async (req, res) => res.json({ data: await s.list() }),
    create: async (req, res) => { const c = await s.create(req.valid.body); await a.record(req, 'category.create', 'category', c.id, { name: c.name }); res.status(201).json({ data: c }); },
    update: async (req, res) => { const c = await s.update(req.valid.params.id, req.valid.body); await a.record(req, 'category.update', 'category', c.id, { fields: Object.keys(req.valid.body) }); res.json({ data: c }); },
  };
}
module.exports = { categoriesController };
