'use strict';
const { z, text, email, cost, noQuery, page, limit, searchText } = require('./common');
const update = { query: noQuery, body: z.object({
  shopName: text(3, 100).optional(), ownerName: text(3, 100).optional(), phone: z.string().trim().regex(/^[0-9+() -]{7,20}$/).optional(), email: email.optional(),
  address: text(5, 255).optional(), city: text(2, 100).optional(), openingHours: text(3, 100).optional(), deliveryFee: cost.optional(), freeDeliveryOver: cost.optional(),
}).strict().refine((o) => Object.keys(o).length > 0, 'Send at least one field to change') };
const audit = { query: z.object({ action: z.string().regex(/^[a-z_.]{3,60}$/).optional(), page, limit: limit(50) }).strict() };
module.exports = { update, audit, noQuery };
