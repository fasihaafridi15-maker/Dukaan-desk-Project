'use strict';
const { createRouter } = require('../registry');
const { validate } = require('../../middleware/validate');
const v = require('../../validators/suppliers.validators');
function purchasesRoutes(ctx) {
  const r = createRouter(ctx.registry, 'owner', '/api/owner/purchases'); const c = ctx.controllers.purchases;
  r.get('/', { summary: 'Purchase history.', query: 'supplierId, from, to, page, limit', response: '{ data: [{ id, poNumber, supplierId, supplier, date, status, total, itemCount, expenseId, createdAt }], meta }' }, validate(v.pList), c.list);
  r.get('/:id', { summary: 'One purchase with its items.', response: '{ data: purchase + { items: [{ productId, sku, name, quantity, unitCost, lineTotal }] } }', errors: '404' }, validate(v.byId), c.get);
  r.post('/', { summary: 'Record received stock from a supplier. Adds stock, writes ledger rows and creates the linked Stock purchase expense in one transaction. Purchases cannot be edited or deleted afterwards.', body: '{ supplierId, date, items: [{ productId, quantity, unitCost }] } (one line per product)', response: '201 { data: purchase }', errors: '400, 409 SUPPLIER_UNAVAILABLE / PRODUCT_UNAVAILABLE' }, validate(v.pCreate), c.create);
  return r.router;
}
module.exports = { purchasesRoutes };
