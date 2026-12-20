'use strict';
const { createRouter } = require('../registry');
const { validate } = require('../../middleware/validate');
const v = require('../../validators/customers.validators');
function customersRoutes(ctx) {
  const r = createRouter(ctx.registry, 'owner', '/api/owner/customers'); const c = ctx.controllers.customers;
  r.get('/', { summary: 'List and search customers (contains personal data: owner only).', query: 'q (name, phone, email), city, page, limit', response: '{ data: [{ id, name, phone, email, city, address, source, orderCount, completedSpend, lastOrderAt, createdAt }], meta }' }, validate(v.list), c.list);
  r.get('/:id', { summary: 'One customer.', response: '{ data: customer }', errors: '404' }, validate(v.byId), c.get);
  r.get('/:id/orders', { summary: 'A customer\'s order history.', query: 'page, limit', response: '{ data: [{ id, orderNumber, status, total, placedAt }], meta }', errors: '404' }, validate(v.orders), c.orders);
  r.patch('/:id', { summary: 'Edit contact details (the phone number is the identity and cannot be changed). Old orders keep the details they were placed with.', body: 'any of { name, email (or null), city, address }', response: '{ data: customer }' }, validate(v.update), c.update);
  return r.router;
}
module.exports = { customersRoutes };
