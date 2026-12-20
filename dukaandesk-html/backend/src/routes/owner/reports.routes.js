'use strict';
const { createRouter } = require('../registry');
const { validate } = require('../../middleware/validate');
const v = require('../../validators/reports.validators');
const RANGE = 'from, to (Pakistan dates YYYY-MM-DD, inclusive; default: this month to today)';
function reportsRoutes(ctx) {
  const r = createRouter(ctx.registry, 'owner', '/api/owner/reports'); const c = ctx.controllers.reports;
  r.get('/summary', { summary: 'Financial summary: revenue, order value, cancelled orders, profit and cash flow, kept strictly separate (see docs).', query: RANGE, response: '{ data: { from, to, currency, revenue{itemsRevenue,onlineItemsRevenue,walkInRevenue,deliveryFeesCollected}, orderValue{nonCancelledOrderValue,openOrderValueBookedInPeriod,currentOpenOrders{count,value}}, cancelledOrders{count,value}, profit{cogs,grossProfit,operatingExpenses,netProfit,netProfitInclDeliveryFees}, cashFlow{cashIn,operatingExpenses,stockPurchases,cashOut,netCashFlow} } }' }, validate(v.summary), c.summary);
  r.get('/daily-sales', { summary: 'Day-by-day sales (max 92 days). Revenue counts completed orders and live walk-in sales only.', query: 'from, to (required)', response: '{ data: [{ date, completedSales, itemsRevenue, onlineItemsRevenue, walkInRevenue, deliveryFees, cogs, grossProfit, ordersPlaced, orderValueBooked, cancelledOrders, cancelledValue }] }' }, validate(v.daily), c.daily);
  r.get('/monthly-sales', { summary: 'Twelve monthly rows for a year.', query: 'year (e.g. 2026)', response: '{ data: [{ month, itemsRevenue, onlineItemsRevenue, walkInRevenue, deliveryFees, cogs, grossProfit, ordersPlaced, orderValueBooked }] }' }, validate(v.monthly), c.monthly);
  r.get('/orders', { summary: 'Orders placed in the period, counted and valued by status (pending value is NOT revenue).', query: RANGE, response: '{ data: { from, to, byStatus: { pending|processing|completed|cancelled: { count, value } } } }' }, validate(v.range), c.orders);
  r.get('/walk-in-sales', { summary: 'Walk-in sales by payment method, plus voided sales.', query: RANGE, response: '{ data: { from, to, byPaymentMethod: [{ method, count, total }], totalSales, totalAmount, voided: { count, value } } }' }, validate(v.range), c.walkIn);
  r.get('/expenses', { summary: 'Expenses by category with operating expenses and stock purchases kept apart.', query: RANGE, response: '{ data: { from, to, byCategory: [{ category, isStockPurchase, count, total }], operatingExpenses, stockPurchases, totalCashOut } }' }, validate(v.range), c.expenses);
  r.get('/inventory', { summary: 'Inventory summary for active products.', response: '{ data: { activeProducts, totalUnits, stockValueAtCost, stockValueAtPrice, outOfStock, lowStock } }' }, validate(v.none), c.inventory);
  r.get('/low-stock', { summary: 'Active products at or below their reorder level.', response: '{ data: [{ productId, sku, name, category, stock, reorderLevel, level }] }' }, validate(v.none), c.lowStock);
  r.get('/best-sellers', { summary: 'Best-selling products from completed orders and live walk-in sales.', query: 'limit (1-50, default 10), from, to (optional)', response: '{ data: [{ productId, sku, name, unitsSold, itemsRevenue, cogs, grossProfit }] }' }, validate(v.best), c.bestSellers);
  return r.router;
}
module.exports = { reportsRoutes };
