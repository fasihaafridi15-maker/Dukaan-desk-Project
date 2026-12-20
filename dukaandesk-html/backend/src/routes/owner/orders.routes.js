'use strict';
const { createRouter } = require('../registry');
const { validate } = require('../../middleware/validate');
const v = require('../../validators/orders.validators');
function ordersRoutes(ctx) {
  const r = createRouter(ctx.registry, 'owner', '/api/owner/orders'); const c = ctx.controllers.orders;
  r.get('/', { summary: 'List orders with search and filters.', query: 'status, q (order number, name or phone), from, to (Pakistan dates, by placed date), page, limit, sort (newest|oldest|total)', response: '{ data: [order], meta }; order = { id, orderNumber, status, customerId, customer{name,phone,email,city,address}, paymentMethod, createdVia, subtotal, deliveryFee, total, itemCount, cancelReason, placedAt, completedAt, cancelledAt }' }, validate(v.list), c.list);
  r.get('/:id', { summary: 'One order with its item snapshots (price and cost at order time).', response: '{ data: order + { items: [{ productId, sku, name, quantity, unitPrice, unitCost, lineTotal, image }] } }', errors: '404' }, validate(v.byId), c.get);
  r.get('/:id/history', { summary: 'Status timeline of an order.', response: '{ data: [{ from, to, note, by, at }] }', errors: '404' }, validate(v.byId), c.history);
  r.post('/', { summary: 'Owner creates an order for a customer (same server-side pricing as checkout).', body: '{ customer: { name, phone, email?, city, address }, items: [{ productId, quantity }] }', response: '201 { data: order }', errors: '400, 409 PRODUCT_UNAVAILABLE / INSUFFICIENT_STOCK' }, validate(v.create), c.create);
  r.post('/:id/status', { summary: 'Move an order along the approved path: pending -> processing -> completed; pending|processing -> cancelled. Cancelling returns the stock exactly once.', body: '{ status: processing|completed|cancelled, note? }', response: '{ data: order }', errors: '404, 409 STATUS_NOT_ALLOWED (also for a repeated cancel)' }, validate(v.status), c.changeStatus);
  return r.router;
}
module.exports = { ordersRoutes };
