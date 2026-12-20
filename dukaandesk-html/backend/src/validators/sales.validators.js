'use strict';
const { z, text, page, limit, searchText, dateStr, idParams, noQuery, orderItems } = require('./common');
const method = z.enum(['cash', 'easypaisa', 'jazzcash', 'bank_transfer']);
const list = { query: z.object({ q: searchText.optional(), method: method.optional(), from: dateStr.optional(), to: dateStr.optional(), state: z.enum(['all', 'live', 'voided']).default('all'), page, limit: limit(20) }).strict() };
const byId = { params: idParams, query: noQuery };
const create = { query: noQuery, body: z.object({ paymentMethod: method, items: orderItems, soldAt: z.string().datetime({ offset: false }).optional() }).strict() };
const voidSale = { params: idParams, query: noQuery, body: z.object({ reason: text(3, 255) }).strict() };
module.exports = { list, byId, create, voidSale };
