'use strict';
function createServices(deps) {
  const mods = {
    public: ['./public.service', 'publicService'], audit: ['./audit.service', 'auditService'],
    products: ['./products.service', 'productsService'], categories: ['./categories.service', 'categoriesService'],
    inventory: ['./inventory.service', 'inventoryService'], orders: ['./orders.service', 'ordersService'],
    sales: ['./sales.service', 'salesService'], expenses: ['./expenses.service', 'expensesService'],
    customers: ['./customers.service', 'customersService'], suppliers: ['./suppliers.service', 'suppliersService'],
    purchases: ['./purchases.service', 'purchasesService'], reports: ['./reports.service', 'reportsService'],
    settings: ['./settings.service', 'settingsService'], auth: ['./auth.service', 'authService'],
  };
  const out = {};
  for (const [k, [file, fn]] of Object.entries(mods)) out[k] = require(file)[fn](deps);
  return out;
}
module.exports = { createServices };
