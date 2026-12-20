'use strict';
const { createRouter } = require('../registry');
const { validate } = require('../../middleware/validate');
const v = require('../../validators/public.validators');
const { noQuery } = require('../../validators/common');

function publicRoutes(ctx) {
  const r = createRouter(ctx.registry, 'public', '/api/public');
  const c = ctx.controllers.public;
  const { orders, orderLookup } = ctx.limiters;
  r.get('/shop', { summary: 'Public shop details needed by the storefront (name, contact, delivery rule).', response: '{ data: { name, phone, email, address, city, openingHours, deliveryFee, freeDeliveryOver, currency } }' }, validate({ query: noQuery }), c.shop);
  r.get('/categories', { summary: 'List active categories.', response: '{ data: [{ id, name, slug, coverImage }] }' }, validate({ query: noQuery }), c.categories);
  r.get('/products', { summary: 'List active products with search, category filter, sorting and paging.', query: 'q (text), category (slug), page, limit (1-100, default 24), sort (name|price_asc|price_desc|newest)', response: '{ data: [product], meta: { page, limit, total } } where product = { id, sku, name, category, categorySlug, description, price, image, inStock, unitsLeft }' }, validate(v.listProducts), c.listProducts);
  r.get('/products/:id', { summary: 'One active product with its image paths.', response: '{ data: product + { images: [path] } }', errors: '404 NOT_FOUND (also for draft/archived products)' }, validate(v.productParams), c.getProduct);
  r.post('/orders', { summary: 'Place a Cash on Delivery order. Prices, delivery fee and totals are calculated by the database.', body: '{ customer: { name, phone, email?, city, address }, items: [{ productId, quantity }] } (no other fields allowed)', response: '201 { data: { orderNumber, publicToken, subtotal, deliveryFee, total } }', errors: '400 VALIDATION_FAILED, 409 PRODUCT_UNAVAILABLE / INSUFFICIENT_STOCK, 429 RATE_LIMITED', rateLimit: 'orders per hour per IP' }, orders, validate(v.createOrder), c.createOrder);
  r.get('/orders/:token', { summary: 'Order confirmation for the buyer. The 32-character secret token is the only way in; the phone number is masked.', response: '{ data: { orderNumber, status, placedAt, paymentMethod, customer: { name, phoneMasked, city, address }, items: [{ name, sku, quantity, unitPrice, lineTotal }], subtotal, deliveryFee, total } }', errors: '404 NOT_FOUND for unknown or malformed tokens, 429 RATE_LIMITED', rateLimit: 'lookups per 15 minutes per IP' }, orderLookup, validate(v.orderToken), c.orderByToken);
  return r.router;
}
module.exports = { publicRoutes };
