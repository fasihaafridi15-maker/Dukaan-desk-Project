'use strict';
const { createRouter } = require('../registry');
const { validate } = require('../../middleware/validate');
const v = require('../../validators/sales.validators');
function salesRoutes(ctx) {
  const r = createRouter(ctx.registry, 'owner', '/api/owner/sales'); const c = ctx.controllers.sales;
  r.get('/', { summary: 'List walk-in sales.', query: 'q (sale number), method (cash|easypaisa|jazzcash|bank_transfer), from, to, state (all|live|voided), page, limit', response: '{ data: [{ id, saleNumber, paymentMethod, total, itemCount, soldAt, voided, voidedAt, voidReason, recordedBy }], meta }' }, validate(v.list), c.list);
  r.get('/:id', { summary: 'One sale with its item snapshots.', response: '{ data: sale + { items } }', errors: '404' }, validate(v.byId), c.get);
  r.post('/', { summary: 'Record a walk-in sale. Prices and total come from the database; stock is reduced in the same transaction.', body: '{ paymentMethod, items: [{ productId, quantity }], soldAt? (ISO UTC datetime, not in the future) }', response: '201 { data: sale }', errors: '400, 409 PRODUCT_UNAVAILABLE / INSUFFICIENT_STOCK' }, validate(v.create), c.create);
  r.post('/:id/void', { summary: 'Void a sale: it stays on record and its stock returns exactly once.', body: '{ reason }', response: '{ data: sale }', errors: '404, 409 ALREADY_VOIDED' }, validate(v.voidSale), c.voidSale);
  return r.router;
}
module.exports = { salesRoutes };
