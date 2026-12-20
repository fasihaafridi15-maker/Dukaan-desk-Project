'use strict';
const { createRouter } = require('../registry');
const { validate } = require('../../middleware/validate');
const v = require('../../validators/products.validators');
const OWN = 'Owner session required (Phase 2C login).';
function productsRoutes(ctx) {
  const r = createRouter(ctx.registry, 'owner', '/api/owner/products'); const c = ctx.controllers.products;
  r.get('/', { summary: 'List products (all statuses) with stock, cost and filters.', query: 'q, categoryId, status (active|draft|archived), page, limit, sort (name|sku|price|stock|updated), dir', response: '{ data: [product], meta }; product = { id, sku, name, categoryId, category, description, price, cost, status, stock, reorderLevel, image, createdAt, updatedAt }' }, validate(v.list), c.list);
  r.get('/:id', { summary: 'One product with its image paths.', response: '{ data: product + { images } }', errors: '404' }, validate(v.byId), c.get);
  r.post('/', { summary: 'Create a product (stock starts at 0; add stock via inventory or purchases).', body: '{ sku, name, categoryId, description?, price, cost, status? (active|draft, default draft), images?: [path] }', response: '201 { data: product }', errors: '400, 409 DUPLICATE (SKU)' }, validate(v.create), c.create);
  r.patch('/:id', { summary: 'Update product fields. Stock cannot be changed here.', body: 'any of { sku, name, categoryId, description, price, cost, status (active|draft) }', response: '{ data: product }', errors: '400, 404, 409' }, validate(v.update), c.update);
  r.patch('/:id/price', { summary: 'Change the selling price (and optionally the cost). Existing orders keep their old price.', body: '{ price, cost? }', response: '{ data: product }' }, validate(v.setPrice), c.setPrice);
  r.post('/:id/archive', { summary: 'Archive (soft-delete) a product. Products with history are never physically deleted.', response: '{ data: product }' }, validate(v.byId), c.archive);
  r.put('/:id/images', { summary: 'Replace the product\'s image list with existing image paths (no upload).', body: '{ paths: [ "images/products/clothing/cl1.jpg" ] }', response: '{ data: product + images }', errors: '400 (path invalid or file missing)' }, validate(v.setImages), c.setImages);
  return r.router;
}
module.exports = { productsRoutes };
