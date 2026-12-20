'use strict';
const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const mysql = require('mysql2/promise');
const h = require('./helpers');
const { runMigrations, MigrationError, listMigrationFiles } = require('../src/database/migrate');

const adminFor = (db) => ({ ...h.adminOptions(), database: db.name });
const q = async (db, sql, p) => (await db.admin.query(sql, p))[0];

describe('Node migration runner', () => {
  const dbs = [];
  after(async () => { for (const d of dbs) await h.dropTestDatabase(d); });

  it('fresh install applies every migration and records checksums', async () => {
    const db = await h.createTestDatabase({ migrate: false }); dbs.push(db);
    const r = await runMigrations({ adminConfig: adminFor(db), migrationsDir: h.MIGRATIONS });
    const files = listMigrationFiles(h.MIGRATIONS);
    assert.equal(r.applied.length, files.length); assert.equal(files.length, 11);
    const rows = await q(db, 'SELECT version, checksum FROM schema_migrations ORDER BY version');
    assert.equal(rows.length, 11);
    for (const f of files) assert.equal(rows.find((x) => x.version === f.version).checksum, f.checksum, `checksum for ${f.version}`);
    assert.equal((await q(db, "SELECT COUNT(*) c FROM information_schema.tables WHERE table_schema=? AND table_type='BASE TABLE'", [db.name]))[0].c, 22);
    assert.equal((await q(db, "SELECT COUNT(*) c FROM information_schema.triggers WHERE trigger_schema=?", [db.name]))[0].c, 24);
    assert.equal((await q(db, "SELECT COUNT(*) c FROM information_schema.routines WHERE routine_schema=? AND routine_type='PROCEDURE'", [db.name]))[0].c, 19);
    assert.equal((await q(db, 'SELECT COUNT(*) c FROM shop_settings'))[0].c, 1);
    assert.equal((await q(db, "SELECT last_number n FROM sequences WHERE name='order'"))[0].n, 1042);
  });

  it('running again applies nothing and changes nothing', async () => {
    const db = await h.createTestDatabase({ migrate: false }); dbs.push(db);
    await runMigrations({ adminConfig: adminFor(db), migrationsDir: h.MIGRATIONS });
    const before = await q(db, 'SELECT version, checksum, applied_at FROM schema_migrations ORDER BY version');
    const r = await runMigrations({ adminConfig: adminFor(db), migrationsDir: h.MIGRATIONS });
    assert.deepEqual(r.applied, []); assert.equal(r.alreadyApplied, 11);
    assert.deepEqual(await q(db, 'SELECT version, checksum, applied_at FROM schema_migrations ORDER BY version'), before);
  });

  it('--status style run reports pending files and changes nothing', async () => {
    const db = await h.createTestDatabase({ migrate: false }); dbs.push(db);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ddm-')); for (const f of listMigrationFiles(h.MIGRATIONS).slice(0, 8)) fs.writeFileSync(path.join(tmp, f.file), f.text);
    await runMigrations({ adminConfig: adminFor(db), migrationsDir: tmp });
    const s = await runMigrations({ adminConfig: adminFor(db), migrationsDir: h.MIGRATIONS, statusOnly: true });
    assert.deepEqual(s.pending, ['008_corrections_and_guards', '009_business_procedures', '010_public_and_reporting_views']);
    assert.equal((await q(db, 'SELECT COUNT(*) c FROM schema_migrations'))[0].c, 8);
    fs.rmSync(tmp, { recursive: true });
  });

  it('upgrades a database that only has the original 000-007 and fixes the sequence off-by-one', async () => {
    const db = await h.createTestDatabase({ migrate: false }); dbs.push(db);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ddm-')); for (const f of listMigrationFiles(h.MIGRATIONS).slice(0, 8)) fs.writeFileSync(path.join(tmp, f.file), f.text);
    await runMigrations({ adminConfig: adminFor(db), migrationsDir: tmp });
    assert.equal((await q(db, "SELECT next_value n FROM sequences WHERE name='order'"))[0].n, 1043);   // the old buggy state
    const r = await runMigrations({ adminConfig: adminFor(db), migrationsDir: h.MIGRATIONS });
    assert.equal(r.applied.length, 3);
    assert.deepEqual(await q(db, 'SELECT name, last_number FROM sequences ORDER BY name'), [{ name: 'order', last_number: 1042 }, { name: 'purchase', last_number: 104 }, { name: 'sale', last_number: 310 }]);
    assert.equal((await q(db, 'SELECT COUNT(*) c FROM schema_migrations WHERE checksum IS NULL'))[0].c, 0);
    fs.rmSync(tmp, { recursive: true });
  });

  it('refuses when an applied migration file was edited', async () => {
    const db = await h.createTestDatabase({ migrate: false }); dbs.push(db);
    await runMigrations({ adminConfig: adminFor(db), migrationsDir: h.MIGRATIONS });
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ddm-')); for (const f of listMigrationFiles(h.MIGRATIONS)) fs.writeFileSync(path.join(tmp, f.file), f.file.startsWith('002') ? f.text + '\n-- edited' : f.text);
    await assert.rejects(runMigrations({ adminConfig: adminFor(db), migrationsDir: tmp }), (e) => e instanceof MigrationError && /002_catalog_inventory was changed after it was applied/.test(e.message));
    fs.rmSync(tmp, { recursive: true });
  });

  it('refuses an out-of-order state and an applied migration whose file is missing', async () => {
    const db = await h.createTestDatabase({ migrate: false }); dbs.push(db);
    await runMigrations({ adminConfig: adminFor(db), migrationsDir: h.MIGRATIONS });
    await q(db, "DELETE FROM schema_migrations WHERE version='003_orders_sales_purchases'");
    await assert.rejects(runMigrations({ adminConfig: adminFor(db), migrationsDir: h.MIGRATIONS }), /Out-of-order/);
    await q(db, "INSERT INTO schema_migrations (version, checksum) VALUES ('003_orders_sales_purchases', NULL)");
    await q(db, "INSERT INTO schema_migrations (version) VALUES ('999_ghost')");
    await assert.rejects(runMigrations({ adminConfig: adminFor(db), migrationsDir: h.MIGRATIONS }), /999_ghost has no file/);
  });

  it('a missing database is reported, not created or dropped, unless createDb is requested', async () => {
    const name = `dukaandesk_test_${h.hex(4)}`;
    const admin = await mysql.createConnection(h.adminOptions());
    try {
      await assert.rejects(runMigrations({ adminConfig: { ...h.adminOptions(), database: name }, migrationsDir: h.MIGRATIONS }), /does not exist/);
      const [[x]] = await admin.query('SELECT COUNT(*) c FROM information_schema.schemata WHERE schema_name=?', [name]); assert.equal(x.c, 0);
      await runMigrations({ adminConfig: { ...h.adminOptions(), database: name }, migrationsDir: h.MIGRATIONS, createDb: true });
      const [[y]] = await admin.query('SELECT COUNT(*) c FROM information_schema.schemata WHERE schema_name=?', [name]); assert.equal(y.c, 1);
    } finally { await admin.query(`DROP DATABASE IF EXISTS \`${name}\``); await admin.end(); }
  });

  it('two runners at the same time cannot apply anything twice (named lock)', async () => {
    const db = await h.createTestDatabase({ migrate: false }); dbs.push(db);
    const cfg = adminFor(db);
    const [a, b] = await Promise.all([runMigrations({ adminConfig: cfg, migrationsDir: h.MIGRATIONS }), runMigrations({ adminConfig: cfg, migrationsDir: h.MIGRATIONS })]);
    assert.equal(a.applied.length + b.applied.length, 11);
    assert.equal((await q(db, 'SELECT COUNT(*) c FROM schema_migrations'))[0].c, 11);
  });

  it('produces the same schema as the shell runner database/migrate.sh', async () => {
    const dbNode = await h.createTestDatabase({ migrate: false }); dbs.push(dbNode);
    const dbShell = await h.createTestDatabase({ migrate: false }); dbs.push(dbShell);
    await runMigrations({ adminConfig: adminFor(dbNode), migrationsDir: h.MIGRATIONS });
    const a = h.adminOptions(); const conn = a.socketPath ? `-S ${a.socketPath}` : `-h ${a.host} -P ${a.port}`;
    const r = spawnSync('bash', [path.join(h.PROJECT, 'database', 'migrate.sh'), '--db', dbShell.name], { env: { ...process.env, MYSQL_CMD: `mysql -u ${a.user} ${conn}`, MYSQL_PWD: a.password }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const snap = async (db) => ({
      cols: await q(db, 'SELECT table_name t, column_name c, column_type ty, is_nullable n, column_default d, extra e FROM information_schema.columns WHERE table_schema=? ORDER BY 1,2', [db.name]),
      idx: await q(db, 'SELECT table_name t, index_name i, column_name c, non_unique u FROM information_schema.statistics WHERE table_schema=? ORDER BY 1,2,3', [db.name]),
      trg: await q(db, 'SELECT trigger_name n, event_manipulation e, event_object_table t, action_timing a FROM information_schema.triggers WHERE trigger_schema=? ORDER BY 1', [db.name]),
      rou: await q(db, 'SELECT routine_name n, routine_type t FROM information_schema.routines WHERE routine_schema=? ORDER BY 1', [db.name]),
      chk: await q(db, 'SELECT constraint_name n, table_name t FROM information_schema.table_constraints WHERE table_schema=? AND constraint_type=\'CHECK\' ORDER BY 1', [db.name]),
      sum: await q(db, 'SELECT version, checksum FROM schema_migrations ORDER BY version'),
      ref: await q(db, 'SELECT (SELECT COUNT(*) FROM categories) c, (SELECT COUNT(*) FROM expense_categories) e, (SELECT COUNT(*) FROM shop_settings) s'),
    });
    assert.deepEqual(await snap(dbNode), await snap(dbShell));
  });
});
