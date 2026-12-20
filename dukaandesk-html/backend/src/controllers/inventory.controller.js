'use strict';
function inventoryController({ services }) {
  const s = services.inventory, a = services.audit;
  return {
    list: async (req, res) => { const { items, total } = await s.list(req.valid.query); const { page, limit } = req.valid.query; res.json({ data: items, meta: { page, limit, total } }); },
    lowStock: async (req, res) => res.json({ data: await s.lowStock() }),
    movements: async (req, res) => { const r = await s.movements(req.valid.params.productId, req.valid.query); const { page, limit } = req.valid.query; res.json({ data: r.items, meta: { page, limit, total: r.total } }); },
    adjust: async (req, res) => { const { productId } = req.valid.params; const { delta, reason } = req.valid.body; const r = await s.adjust(productId, delta, reason, req.owner.id); await a.record(req, 'stock.adjust', 'product', productId, { delta, stockAfter: r.stock }); res.json({ data: r }); },
    setStock: async (req, res) => { const { productId } = req.valid.params; const { quantity, reason } = req.valid.body; const r = await s.setStock(productId, quantity, reason, req.owner.id); await a.record(req, 'stock.set', 'product', productId, { stockAfter: r.stock }); res.json({ data: r }); },
    setReorder: async (req, res) => { const { productId } = req.valid.params; const r = await s.setReorderLevel(productId, req.valid.body.reorderLevel); await a.record(req, 'stock.reorder_level', 'product', productId, { reorderLevel: r.reorderLevel }); res.json({ data: r }); },
  };
}
module.exports = { inventoryController };
