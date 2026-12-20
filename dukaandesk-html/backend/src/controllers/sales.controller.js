'use strict';
function salesController({ services }) {
  const s = services.sales, a = services.audit;
  return {
    list: async (req, res) => { const { items, total } = await s.list(req.valid.query); const { page, limit } = req.valid.query; res.json({ data: items, meta: { page, limit, total } }); },
    get: async (req, res) => res.json({ data: await s.get(req.valid.params.id) }),
    create: async (req, res) => { const x = await s.create(req.valid.body, req.owner.id); await a.record(req, 'sale.create', 'sale', x.id, { saleNumber: x.saleNumber, total: x.total, method: x.paymentMethod }); res.status(201).json({ data: x }); },
    voidSale: async (req, res) => { const x = await s.voidSale(req.valid.params.id, req.valid.body.reason, req.owner.id); await a.record(req, 'sale.void', 'sale', x.id, { saleNumber: x.saleNumber }); res.json({ data: x }); },
  };
}
module.exports = { salesController };
