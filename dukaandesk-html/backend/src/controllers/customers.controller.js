'use strict';
function customersController({ services }) {
  const s = services.customers, a = services.audit;
  return {
    list: async (req, res) => { const { items, total } = await s.list(req.valid.query); const { page, limit } = req.valid.query; res.json({ data: items, meta: { page, limit, total } }); },
    get: async (req, res) => res.json({ data: await s.get(req.valid.params.id) }),
    orders: async (req, res) => { const r = await s.orders(req.valid.params.id, req.valid.query); const { page, limit } = req.valid.query; res.json({ data: r.items, meta: { page, limit, total: r.total } }); },
    update: async (req, res) => { const c = await s.update(req.valid.params.id, req.valid.body); await a.record(req, 'customer.update', 'customer', c.id, { fields: Object.keys(req.valid.body) }); res.json({ data: c }); },
  };
}
module.exports = { customersController };
