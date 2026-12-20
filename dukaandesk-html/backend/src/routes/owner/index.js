'use strict';
const express = require('express');
const MODULES = ['products', 'categories', 'inventory', 'orders', 'sales', 'expenses', 'customers', 'suppliers', 'purchases', 'reports', 'settings'];
// All owner routers are mounted under ONE router. app.js puts the owner guard (session + requireOwner + CSRF)
// in front of this router, so a route added here cannot be reached without it.
function ownerRoutes(ctx) {
  const router = express.Router();
  for (const m of MODULES) router.use('/' + (m === 'inventory' ? 'inventory' : m), require(`./${m}.routes`)[`${m}Routes`](ctx));
  router.use('/audit-logs', require('./audit.routes').auditRoutes(ctx));
  return router;
}
module.exports = { ownerRoutes, MODULES };
