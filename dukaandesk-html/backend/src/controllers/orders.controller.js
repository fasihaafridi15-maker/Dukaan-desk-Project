'use strict';
function ordersController({ services }) {
  const s = services.orders, a = services.audit;
  return {
    list: async (req, res) => { const { items, total } = await s.list(req.valid.query); const { page, limit } = req.valid.query; res.json({ data: items, meta: { page, limit, total } }); },
    get: async (req, res) => res.json({ data: await s.get(req.valid.params.id) }),
    history: async (req, res) => res.json({ data: await s.history(req.valid.params.id) }),
    create: async (req, res) => { const o = await s.createForCustomer(req.valid.body, req.owner.id); await a.record(req, 'order.create', 'order', o.id, { orderNumber: o.orderNumber, total: o.total }); res.status(201).json({ data: o }); },
    changeStatus: async (req, res) => {
      const { status, note } = req.valid.body; const o = await s.changeStatus(req.valid.params.id, status, note, req.owner.id);
      await a.record(req, 'order.status', 'order', o.id, { orderNumber: o.orderNumber, to: status }); res.json({ data: o });
    },
  };
}
module.exports = { ordersController };
