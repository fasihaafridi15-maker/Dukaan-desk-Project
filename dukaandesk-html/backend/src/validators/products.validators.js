'use strict';
const { z, text, optText, price, cost, pathId, bodyId, page, limit, searchText, imagePath, idParams, noQuery } = require('./common');

const sku = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._-]{2,29}$/, 'SKU: 3-30 letters, digits, dot, dash or underscore');
const status = z.enum(['active', 'draft', 'archived']);

const list = { query: z.object({
  q: searchText.optional(), categoryId: pathId.optional(), status: status.optional(), page, limit: limit(20),
  sort: z.enum(['name', 'sku', 'price', 'stock', 'updated']).default('name'), dir: z.enum(['asc', 'desc']).default('asc'),
}).strict() };
const create = { query: noQuery, body: z.object({
  sku, name: text(3, 150), categoryId: bodyId, description: optText(1000).optional(), price, cost,
  status: z.enum(['active', 'draft']).default('draft'), images: z.array(imagePath).max(10).optional(),
}).strict() };
const update = { params: idParams, query: noQuery, body: z.object({
  sku: sku.optional(), name: text(3, 150).optional(), categoryId: bodyId.optional(), description: optText(1000).optional(),
  price: price.optional(), cost: cost.optional(), status: z.enum(['active', 'draft']).optional(),
}).strict().refine((o) => Object.keys(o).length > 0, 'Send at least one field to change') };
const setPrice = { params: idParams, query: noQuery, body: z.object({ price, cost: cost.optional() }).strict() };
const byId = { params: idParams, query: noQuery };
const setImages = { params: idParams, query: noQuery, body: z.object({ paths: z.array(imagePath).max(10).refine((a) => new Set(a).size === a.length, 'Duplicate paths') }).strict() };

const catCreate = { query: noQuery, body: z.object({
  name: text(2, 60), slug: z.string().trim().max(60).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Lowercase letters, digits and dashes').optional(),
  coverImagePath: imagePath.optional(), sortOrder: z.number().int().min(0).max(65535).optional(),
}).strict() };
const catUpdate = { params: idParams, query: noQuery, body: z.object({
  name: text(2, 60).optional(), slug: z.string().trim().max(60).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).optional(),
  coverImagePath: imagePath.nullable().optional(), sortOrder: z.number().int().min(0).max(65535).optional(), isActive: z.boolean().optional(),
}).strict().refine((o) => Object.keys(o).length > 0, 'Send at least one field to change') };
module.exports = { list, create, update, setPrice, byId, setImages, catCreate, catUpdate, noQuery };
