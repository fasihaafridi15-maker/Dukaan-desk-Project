'use strict';
function purchasesController({ services }) {
  const s = services.purchases, a = services.audit;
  return {
    list: async (req, res) => { const { items, total } = await s.list(req.valid.query); const { page, limit } = req.valid.query; res.json({ data: items, meta: { page, limit, total } }); },
    get: async (req, res) => res.json({ data: await s.get(req.valid.params.id) }),
    create: async (req, res) => { const p = await s.create(req.valid.body, req.owner.id); await a.record(req, 'purchase.create', 'purchase', p.id, { poNumber: p.poNumber, total: p.total, supplierId: p.supplierId }); res.status(201).json({ data: p }); },
  };
}
module.exports = { purchasesController };
