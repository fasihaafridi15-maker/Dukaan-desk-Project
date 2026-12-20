'use strict';
const { createRouter } = require('../registry');
const { validate } = require('../../middleware/validate');
const v = require('../../validators/expenses.validators');
function expensesRoutes(ctx) {
  const r = createRouter(ctx.registry, 'owner', '/api/owner/expenses'); const c = ctx.controllers.expenses;
  r.get('/', { summary: 'List expenses with filters; meta.totalAmount is the sum of all matches.', query: 'q, categoryId, kind (all|operating|stock), from, to (YYYY-MM-DD), page, limit', response: '{ data: [{ id, date, categoryId, category, isStockPurchase, amount, description, purchaseId, linkedToPurchase, createdAt }], meta }' }, validate(v.list), c.list);
  r.get('/categories', { summary: 'List expense categories.', response: '{ data: [{ id, name, isStockPurchase, isActive }] }' }, validate({ query: v.noQuery }), c.categories);
  r.post('/categories', { summary: 'Create an operating expense category.', body: '{ name }', response: '201 { data: category }', errors: '409 DUPLICATE' }, validate(v.catCreate), c.createCategory);
  r.patch('/categories/:id', { summary: 'Rename or deactivate an expense category.', body: 'any of { name, isActive }', response: '{ data: category }' }, validate(v.catUpdate), c.updateCategory);
  r.get('/:id', { summary: 'One expense.', response: '{ data: expense }', errors: '404' }, validate(v.byId), c.get);
  r.post('/', { summary: 'Record an expense.', body: '{ date, categoryId, amount (>0), description }', response: '201 { data: expense }', errors: '400' }, validate(v.create), c.create);
  r.patch('/:id', { summary: 'Edit an expense. Expenses created by a supplier purchase cannot be edited.', body: 'any of { date, categoryId, amount, description }', response: '{ data: expense }', errors: '404, 409 RULE_VIOLATION' }, validate(v.update), c.update);
  r.delete('/:id', { summary: 'Delete an expense. Expenses created by a supplier purchase cannot be deleted.', response: '{ data: { id, deleted: true } }', errors: '404, 409 RULE_VIOLATION' }, validate(v.byId), c.remove);
  return r.router;
}
module.exports = { expensesRoutes };
