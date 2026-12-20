'use strict';
function reportsController({ services }) {
  const s = services.reports;
  const wrap = (fn) => async (req, res) => res.json({ data: await fn(req.valid.query || {}) });
  return {
    summary: wrap((q) => s.summary(q)), daily: wrap((q) => s.dailySales(q)), monthly: wrap((q) => s.monthlySales(q)), orders: wrap((q) => s.orders(q)),
    walkIn: wrap((q) => s.walkIn(q)), expenses: wrap((q) => s.expenses(q)), inventory: wrap(() => s.inventory()), lowStock: wrap(() => s.lowStock()), bestSellers: wrap((q) => s.bestSellers(q)),
  };
}
module.exports = { reportsController };
