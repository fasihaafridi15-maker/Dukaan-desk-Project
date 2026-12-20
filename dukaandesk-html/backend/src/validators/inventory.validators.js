'use strict';
const { z, text, pathId, page, limit, searchText, idParams, noQuery } = require('./common');
const pid = z.object({ productId: pathId }).strict();
const list = { query: z.object({ q: searchText.optional(), categoryId: pathId.optional(), level: z.enum(['all', 'low', 'out']).default('all'), status: z.enum(['active', 'draft', 'archived']).optional(), page, limit: limit(20) }).strict() };
const movements = { params: pid, query: z.object({ page, limit: limit(20) }).strict() };
const adjust = { params: pid, query: noQuery, body: z.object({ delta: z.number().int().refine((n) => n !== 0 && Math.abs(n) <= 1000000, 'A non-zero whole number, at most 1,000,000'), reason: text(3, 255) }).strict() };
const setStock = { params: pid, query: noQuery, body: z.object({ quantity: z.number().int().min(0).max(10000000), reason: text(3, 255) }).strict() };
const reorder = { params: pid, query: noQuery, body: z.object({ reorderLevel: z.number().int().min(0).max(100000) }).strict() };
module.exports = { list, movements, adjust, setStock, reorder, noQuery, idParams };
