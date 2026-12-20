'use strict';
function createControllers(deps) {
  const mods = ['public', 'products', 'categories', 'inventory', 'orders', 'sales', 'expenses', 'customers', 'suppliers', 'purchases', 'reports', 'settings', 'auth'];
  const out = {};
  for (const m of mods) out[m] = require(`./${m}.controller`)[`${m}Controller`](deps);
  return out;
}
module.exports = { createControllers };
