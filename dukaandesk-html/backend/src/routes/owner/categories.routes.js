'use strict';
const { createRouter } = require('../registry');
const { validate } = require('../../middleware/validate');
const v = require('../../validators/products.validators');
function categoriesRoutes(ctx) {
  const r = createRouter(ctx.registry, 'owner', '/api/owner/categories'); const c = ctx.controllers.categories;
  r.get('/', { summary: 'List all categories including inactive ones.', response: '{ data: [{ id, name, slug, coverImage, sortOrder, isActive, productCount, createdAt }] }' }, validate({ query: v.noQuery }), c.list);
  r.post('/', { summary: 'Create a category.', body: '{ name, slug?, coverImagePath?, sortOrder? }', response: '201 { data: category }', errors: '409 DUPLICATE' }, validate(v.catCreate), c.create);
  r.patch('/:id', { summary: 'Update or deactivate a category (categories are never deleted).', body: 'any of { name, slug, coverImagePath, sortOrder, isActive }', response: '{ data: category }' }, validate(v.catUpdate), c.update);
  return r.router;
}
module.exports = { categoriesRoutes };
