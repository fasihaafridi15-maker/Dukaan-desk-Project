'use strict';
const { createRouter } = require('../registry');
const { validate } = require('../../middleware/validate');
const v = require('../../validators/inventory.validators');
function inventoryRoutes(ctx) {
  const r = createRouter(ctx.registry, 'owner', '/api/owner/inventory'); const c = ctx.controllers.inventory;
  r.get('/', { summary: 'Inventory overview with stock level (ok|low|out) and stock value.', query: 'q, categoryId, level (all|low|out), status, page, limit', response: '{ data: [{ productId, sku, name, category, status, stock, reorderLevel, level, stockValueAtCost, stockValueAtPrice }], meta }' }, validate(v.list), c.list);
  r.get('/low-stock', { summary: 'Active products at or below their reorder level.', response: '{ data: [{ productId, sku, name, category, stock, reorderLevel, level }] }' }, validate({ query: v.noQuery }), c.lowStock);
  r.get('/:productId/movements', { summary: 'Stock ledger for one product (newest first).', query: 'page, limit', response: '{ data: [{ id, type, change, stockAfter, reason, reference, by, at }], meta }', errors: '404' }, validate(v.movements), c.movements);
  r.post('/:productId/adjust', { summary: 'Add or remove stock by a relative amount, with a reason (writes a ledger row).', body: '{ delta: non-zero integer, reason }', response: '{ data: { productId, stock } }', errors: '409 INSUFFICIENT_STOCK (would go below 0), 404' }, validate(v.adjust), c.adjust);
  r.post('/:productId/set', { summary: 'Set stock to a counted number, with a reason (writes a ledger row).', body: '{ quantity: integer >= 0, reason }', response: '{ data: { productId, stock } }', errors: '400 (same as current), 404' }, validate(v.setStock), c.setStock);
  r.patch('/:productId/reorder-level', { summary: 'Change the low-stock threshold (does not change stock).', body: '{ reorderLevel }', response: '{ data: { productId, reorderLevel, stock } }' }, validate(v.reorder), c.setReorder);
  return r.router;
}
module.exports = { inventoryRoutes };
