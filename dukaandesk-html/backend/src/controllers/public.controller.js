'use strict';
function publicController({ services }) {
  const s = services.public;
  return {
    shop: async (req, res) => res.json({ data: await s.shop() }),
    categories: async (req, res) => res.json({ data: await s.categories() }),
    listProducts: async (req, res) => {
      const { items, total } = await s.listProducts(req.valid.query);
      const { page, limit } = req.valid.query;
      res.json({ data: items, meta: { page, limit, total } });
    },
    getProduct: async (req, res) => res.json({ data: await s.getProduct(req.valid.params.id) }),
    createOrder: async (req, res) => res.status(201).json({ data: await s.placeOrder(req.valid.body) }),
    orderByToken: async (req, res) => res.json({ data: await s.orderByToken(req.valid.params.token) }),
  };
}
module.exports = { publicController };
