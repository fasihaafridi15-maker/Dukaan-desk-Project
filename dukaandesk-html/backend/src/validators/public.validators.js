'use strict';
const { z, page, limit, searchText, bodyId, pathId, orderItems, customerBody, noQuery } = require('./common');

const listProducts = {
  query: z.object({
    q: searchText.optional(), category: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(60).optional(),
    page, limit: limit(24), sort: z.enum(['name', 'price_asc', 'price_desc', 'newest']).default('name'),
  }).strict(),
};
const productParams = { params: z.object({ id: pathId }).strict(), query: noQuery };
const createOrder = { body: z.object({ customer: customerBody, items: orderItems }).strict(), query: noQuery };
// A token that is not 32 hex characters can never match: it is treated exactly like an unknown token (404), not a 400.
const orderToken = { params: z.object({ token: z.string().max(64) }).strict(), query: noQuery };
module.exports = { listProducts, productParams, createOrder, orderToken, bodyId };
