'use strict';
const { createRouter } = require('../registry');
const { validate } = require('../../middleware/validate');
const v = require('../../validators/suppliers.validators');
function suppliersRoutes(ctx) {
  const r = createRouter(ctx.registry, 'owner', '/api/owner/suppliers'); const c = ctx.controllers.suppliers;
  r.get('/', { summary: 'List and search suppliers.', query: 'q, active (true|false), page, limit', response: '{ data: [{ id, name, contactPerson, phone, email, city, address, supplies, isActive, purchaseCount, purchaseTotal, createdAt }], meta }' }, validate(v.list), c.list);
  r.get('/:id', { summary: 'One supplier.', response: '{ data: supplier }', errors: '404' }, validate(v.byId), c.get);
  r.post('/', { summary: 'Add a supplier.', body: '{ name, phone, contactPerson?, email?, city?, address?, supplies? }', response: '201 { data: supplier }', errors: '409 DUPLICATE (name)' }, validate(v.create), c.create);
  r.patch('/:id', { summary: 'Update or deactivate a supplier (suppliers with purchases are never deleted).', body: 'any of { name, phone, contactPerson, email, city, address, supplies, isActive }', response: '{ data: supplier }' }, validate(v.update), c.update);
  return r.router;
}
module.exports = { suppliersRoutes };
