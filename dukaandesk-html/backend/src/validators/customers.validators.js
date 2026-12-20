'use strict';
const { z, text, page, limit, searchText, email, idParams, noQuery } = require('./common');
const list = { query: z.object({ q: searchText.optional(), city: text(2, 60).optional(), page, limit: limit(20) }).strict() };
const byId = { params: idParams, query: noQuery };
const orders = { params: idParams, query: z.object({ page, limit: limit(20) }).strict() };
const update = { params: idParams, query: noQuery, body: z.object({ name: text(3, 100).optional(), email: email.nullable().optional(), city: text(2, 60).optional(), address: text(5, 255).optional() }).strict().refine((o) => Object.keys(o).length > 0, 'Send at least one field to change') };
module.exports = { list, byId, orders, update };
