'use strict';
function productsController({ services }) {
  const s = services.products, a = services.audit;
  return {
    list: async (req, res) => { const { items, total } = await s.list(req.valid.query); const { page, limit } = req.valid.query; res.json({ data: items, meta: { page, limit, total } }); },
    get: async (req, res) => res.json({ data: await s.get(req.valid.params.id) }),
    create: async (req, res) => { const p = await s.create(req.valid.body); await a.record(req, 'product.create', 'product', p.id, { sku: p.sku }); res.status(201).json({ data: p }); },
    update: async (req, res) => { const p = await s.update(req.valid.params.id, req.valid.body); await a.record(req, 'product.update', 'product', p.id, { fields: Object.keys(req.valid.body) }); res.json({ data: p }); },
    setPrice: async (req, res) => { const p = await s.update(req.valid.params.id, req.valid.body); await a.record(req, 'product.price', 'product', p.id, { price: p.price, cost: p.cost }); res.json({ data: p }); },
    archive: async (req, res) => { const p = await s.archive(req.valid.params.id); await a.record(req, 'product.archive', 'product', p.id, { sku: p.sku }); res.json({ data: p }); },
    setImages: async (req, res) => { const p = await s.setImages(req.valid.params.id, req.valid.body.paths); await a.record(req, 'product.images', 'product', p.id, { count: p.images.length }); res.json({ data: p }); },
  };
}
module.exports = { productsController };
