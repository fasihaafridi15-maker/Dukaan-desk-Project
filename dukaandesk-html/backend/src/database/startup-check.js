'use strict';
// Fail-fast checks run before the server accepts traffic. Returns a list of problems (empty = healthy).
const path = require('node:path');
const { listMigrationFiles } = require('./migrate');

async function startupCheck({ publicPool, ownerPool, config }) {
  const problems = [];
  try { await publicPool.query('SELECT 1'); } catch (e) { problems.push('Cannot connect to MySQL with the public account'); }
  try { await ownerPool.query('SELECT 1'); } catch (e) { problems.push('Cannot connect to MySQL with the owner account'); }
  if (problems.length) return problems;
  try {
    const [[pub]] = await publicPool.query('SELECT COUNT(*) AS c FROM v_public_shop');
    if (pub.c !== 1) problems.push('shop_settings must contain exactly one row (run the migrations)');
  } catch { problems.push('The public account cannot read v_public_shop (run the migrations and security/setup-db-users.sh)'); }
  try {
    const [[s]] = await ownerPool.query("SELECT @@session.time_zone AS tz, @@session.sql_mode AS mode, CURRENT_USER() AS who");
    if (s.tz !== '+00:00') problems.push('Database session is not in UTC');
    if (!/STRICT_TRANS_TABLES/.test(s.mode)) problems.push('Database session is not in strict mode');
    if (/^root@/i.test(s.who)) problems.push('The owner connection is using the MySQL root account');
    const [[p]] = await publicPool.query('SELECT CURRENT_USER() AS who');
    if (/^root@/i.test(p.who)) problems.push('The public connection is using the MySQL root account');
  } catch { problems.push('Could not verify the database session settings'); }
  try {
    const dir = path.resolve(config.backendRoot, '..', 'database', 'migrations');
    const files = listMigrationFiles(dir);
    const [rows] = await ownerPool.query('SELECT version, checksum FROM schema_migrations');
    const applied = new Map(rows.map((r) => [r.version, r.checksum]));
    const missing = files.filter((f) => !applied.has(f.version)).map((f) => f.version);
    if (missing.length) problems.push(`Pending database migrations: ${missing.join(', ')} (run: npm run migrate)`);
    for (const f of files) if (applied.get(f.version) && applied.get(f.version) !== f.checksum) problems.push(`Migration ${f.version} differs from what was applied`);
  } catch { problems.push('Could not read schema_migrations'); }
  return problems;
}
module.exports = { startupCheck };
