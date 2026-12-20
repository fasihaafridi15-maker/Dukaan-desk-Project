#!/usr/bin/env node
'use strict';
// npm run migrate            apply pending migrations
// npm run migrate:status     show applied / pending, change nothing
// Options: --create-db (create an EMPTY database if it does not exist), --dir <folder>
// Uses DB_ADMIN_USER / DB_ADMIN_PASSWORD from .env (an admin account; the web server never uses it).
const path = require('node:path');
const { loadDotenv, loadAdminDbConfig, BACKEND_ROOT } = require('../src/config');
const { runMigrations, MigrationError } = require('../src/database/migrate');

(async () => {
  loadDotenv();
  const args = process.argv.slice(2);
  const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  try {
    const adminConfig = loadAdminDbConfig();
    const dir = path.resolve(opt('--dir') || process.env.MIGRATIONS_DIR || path.join(BACKEND_ROOT, '..', 'database', 'migrations'));
    const r = await runMigrations({ adminConfig, migrationsDir: dir, createDb: args.includes('--create-db'), statusOnly: args.includes('--status'), log: (m) => console.log(m) });
    if (!args.includes('--status')) console.log(`Done: ${r.applied.length} applied now, ${r.alreadyApplied} already applied.`);
    else console.log(`${r.pending.length} pending, ${r.alreadyApplied} applied.`);
  } catch (e) {
    console.error(e instanceof MigrationError || e.name === 'ZodError' ? e.message : `Migration failed: ${e.code || ''} ${e.sqlMessage || e.message}`.trim());
    process.exit(1);
  }
})();
