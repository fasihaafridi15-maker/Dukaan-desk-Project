#!/usr/bin/env node
'use strict';
// npm run seed:demo        loads the Phase 1 demo shop into an EMPTY database (needs --yes, which the npm script passes)
// Refuses to run when NODE_ENV=production, and refuses if the shop already has any data (no duplicates).
const mysql = require('mysql2/promise');
const { loadDotenv, loadAdminDbConfig, BACKEND_ROOT } = require('../src/config');
const { loadPhase1 } = require('../seeds/phase1-data');
const { seedDemo } = require('../seeds/demo-seed');
const path = require('node:path');

(async () => {
  loadDotenv();
  if (String(process.env.NODE_ENV).toLowerCase() === 'production') { console.error('Refusing to seed demo data: NODE_ENV is production.'); process.exit(1); }
  if (!process.argv.includes('--yes')) { console.error('This loads DEMO data (fake customers, orders and sales). Run: npm run seed:demo  (or add --yes).'); process.exit(1); }
  let conn;
  try {
    const admin = loadAdminDbConfig();
    const frontendRoot = path.resolve(BACKEND_ROOT, process.env.FRONTEND_ROOT || '..');
    const data = loadPhase1(frontendRoot);
    conn = await mysql.createConnection({ ...admin, multipleStatements: false, charset: 'utf8mb4', dateStrings: true, decimalNumbers: true });
    await conn.query("SET time_zone='+00:00'");
    const r = await seedDemo({ conn, data, log: (m) => console.log(m) });
    console.log('Demo data loaded:', JSON.stringify(r));
    console.log('No owner account was created. Owner setup comes with Phase 2C.');
  } catch (e) {
    console.error('Seed failed (nothing was changed):', e.sqlMessage || e.message);
    process.exitCode = 1;
  } finally { if (conn) await conn.end().catch(() => {}); }
})();
