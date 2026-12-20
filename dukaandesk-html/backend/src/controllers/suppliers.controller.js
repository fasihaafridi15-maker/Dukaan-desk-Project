'use strict';
function suppliersController({ services }) {
  const s = services.suppliers, a = services.audit;
  return {
    list: async (req, res) => { const { items, total } = await s.list(req.valid.query); const { page, limit } = req.valid.query; res.json({ data: items, meta: { page, limit, total } }); },
    get: async (req, res) => res.json({ data: await s.get(req.valid.params.id) }),
    create: async (req, res) => { const x = await s.create(req.valid.body); await a.record(req, 'supplier.create', 'supplier', x.id, { name: x.name }); res.status(201).json({ data: x }); },
    update: async (req, res) => { const x = await s.update(req.valid.params.id, req.valid.body); await a.record(req, 'supplier.update', 'supplier', x.id, { fields: Object.keys(req.valid.body) }); res.json({ data: x }); },
  };
}
module.exports = { suppliersController };
