'use strict';
const { z, text, optText, pathId, page, limit, searchText, dateStr, idParams, noQuery, orderItems, customerBody } = require('./common');
const list = { query: z.object({ status: z.enum(['pending', 'processing', 'completed', 'cancelled']).optional(), q: searchText.optional(), from: dateStr.optional(), to: dateStr.optional(), page, limit: limit(20), sort: z.enum(['newest', 'oldest', 'total']).default('newest') }).strict()
  .refine((q) => !(q.from && q.to) || q.from <= q.to, { message: 'from must not be after to', path: ['from'] }) };
const byId = { params: idParams, query: noQuery };
const create = { query: noQuery, body: z.object({ customer: customerBody, items: orderItems }).strict() };
const status = { params: idParams, query: noQuery, body: z.object({ status: z.enum(['processing', 'completed', 'cancelled']), note: optText(255).optional() }).strict() };
module.exports = { list, byId, create, status };
