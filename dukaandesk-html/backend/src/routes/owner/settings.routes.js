'use strict';
const { createRouter } = require('../registry');
const { validate } = require('../../middleware/validate');
const v = require('../../validators/settings.validators');
function settingsRoutes(ctx) {
  const r = createRouter(ctx.registry, 'owner', '/api/owner/settings'); const c = ctx.controllers.settings;
  r.get('/', { summary: 'Shop settings including owner-only fields.', response: '{ data: { shopName, ownerName, phone, email, address, city, openingHours, deliveryFee, freeDeliveryOver, currency, updatedAt } }' }, validate({ query: v.noQuery }), c.get);
  r.patch('/', { summary: 'Update shop settings. The delivery rule applies to new orders only.', body: 'any of { shopName, ownerName, phone, email, address, city, openingHours, deliveryFee, freeDeliveryOver }', response: '{ data: settings }' }, validate(v.update), c.update);
  return r.router;
}
module.exports = { settingsRoutes };
