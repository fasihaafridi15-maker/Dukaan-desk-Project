'use strict';
// Reads the REAL Phase 1 data (js/catalog.js and the SEED() demo records in js/common.js) so nothing is retyped.
// The website's code runs in an isolated, empty sandbox with fake browser objects; nothing is written anywhere.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadPhase1(frontendRoot) {
  const catalog = fs.readFileSync(path.join(frontendRoot, 'js', 'catalog.js'), 'utf8');
  const common = fs.readFileSync(path.join(frontendRoot, 'js', 'common.js'), 'utf8');
  const marker = '/* ---------- UI helpers';
  const idx = common.indexOf(marker);
  if (idx < 0) throw new Error('js/common.js changed: could not find the "UI helpers" marker. Update seeds/phase1-data.js.');
  const code = `${catalog}\n${common.slice(0, idx)}\n;({ SEED, CATALOG, cover: typeof CATEGORY_COVER !== 'undefined' ? CATEGORY_COVER : {} })`;
  const sandbox = { localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} }, document: { querySelector() { return null; }, querySelectorAll() { return []; }, addEventListener() {} }, window: {}, console: { log() {}, warn() {}, error() {} } };
  const r = vm.runInNewContext(code, sandbox, { timeout: 5000 });
  const seed = JSON.parse(JSON.stringify(r.SEED()));
  return { products: JSON.parse(JSON.stringify(r.CATALOG)), shop: seed.shop, customers: seed.customers, suppliers: seed.suppliers, orders: seed.orders, sales: seed.sales, expenses: seed.expenses, purchases: seed.purchases, categoryCover: r.cover };
}
module.exports = { loadPhase1 };
