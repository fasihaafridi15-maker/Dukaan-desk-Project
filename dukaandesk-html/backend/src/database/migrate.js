'use strict';
// Node port of database/migrate.sh. Same rules, same checksums, same schema_migrations table:
//  * applies only migrations not yet recorded; never reruns one;
//  * stops if an applied file was edited (SHA-256 differs);
//  * stops if the applied set is not an unbroken prefix of the files (out-of-order);
//  * never drops or recreates a database (creating an EMPTY one only with createDb: true);
//  * one runner at a time (MySQL named lock).
// Needs an ADMIN account (it creates tables, triggers, procedures). The web server never runs this.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const mysql = require('mysql2/promise');
const { splitSql } = require('./sql-splitter');

class MigrationError extends Error {}
const FILE_RE = /^(\d{3})_[a-z0-9_]+\.sql$/;
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function listMigrationFiles(dir) {
  const files = fs.readdirSync(dir).filter((f) => FILE_RE.test(f)).sort();
  return files.map((f) => { const buf = fs.readFileSync(path.join(dir, f)); return { version: f.replace(/\.sql$/, ''), file: f, text: buf.toString('utf8'), checksum: sha256(buf) }; });
}

// Older files say "USE dukaandesk;" and "CREATE DATABASE ... dukaandesk": point them at the configured database.
function prepare(text, dbName) {
  return text.replace(/^USE dukaandesk;[ \t]*\r?$/gm, '').replace(/IF NOT EXISTS dukaandesk[ \t]*\r?$/m, `IF NOT EXISTS \`${dbName}\``);
}

async function runMigrations({ adminConfig, migrationsDir, createDb = false, statusOnly = false, log = () => {} }) {
  const dbName = adminConfig.database;
  if (!/^[A-Za-z0-9_]{1,64}$/.test(dbName)) throw new MigrationError('Invalid database name');
  const files = listMigrationFiles(migrationsDir);
  if (!files.length) throw new MigrationError(`No migration files found in ${migrationsDir}`);
  const base = { ...adminConfig, multipleStatements: false, charset: 'utf8mb4', dateStrings: true };
  let conn;
  try {
    if (createDb && !statusOnly) {
      const c0 = await mysql.createConnection({ ...base, database: undefined });
      await c0.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`); await c0.end();
    }
    try { conn = await mysql.createConnection(base); } catch (e) {
      if (e.errno === 1049) throw new MigrationError(`Database "${dbName}" does not exist. Create it first (see backend/README.md) or run with --create-db.`);
      throw e;
    }
    await conn.query("SET time_zone='+00:00'");
    if (!statusOnly) {
      const [[lock]] = await conn.query("SELECT GET_LOCK('dukaandesk_migrate', 10) AS ok");
      if (lock.ok !== 1) throw new MigrationError('Another migration run holds the lock. Try again when it finishes.');
    }
    const [[hasLog]] = await conn.query("SELECT COUNT(*) AS c FROM information_schema.tables WHERE table_schema = ? AND table_name = 'schema_migrations'", [dbName]);
    let applied = new Map(); let hasSum = false;
    if (hasLog.c === 1) {
      const [[cols]] = await conn.query("SELECT COUNT(*) AS c FROM information_schema.columns WHERE table_schema = ? AND table_name = 'schema_migrations' AND column_name = 'checksum'", [dbName]);
      hasSum = cols.c === 1;
      const [rows] = await conn.query(`SELECT version${hasSum ? ', checksum' : ''} FROM schema_migrations`);
      applied = new Map(rows.map((r) => [r.version, r.checksum || null]));
    }
    const known = new Set(files.map((f) => f.version));
    for (const v of applied.keys()) if (!known.has(v)) throw new MigrationError(`Applied migration ${v} has no file in ${migrationsDir}. Refusing to continue.`);
    for (const f of files) {
      if (applied.has(f.version)) {
        const stored = applied.get(f.version);
        if (stored && stored !== f.checksum) throw new MigrationError(`STOP: ${f.version} was changed after it was applied. Never edit an applied migration; add a new one.`);
      }
    }
    let seenPending = false;
    for (const f of files) {
      if (!applied.has(f.version)) seenPending = true;
      else if (seenPending) throw new MigrationError(`Out-of-order state: ${f.version} is applied but an earlier migration is not. Refusing to continue.`);
    }
    const pending = files.filter((f) => !applied.has(f.version));
    if (statusOnly) {
      for (const f of files) log(`${applied.has(f.version) ? 'applied ' : 'PENDING '} ${f.version}`);
      return { applied: [], pending: pending.map((f) => f.version), alreadyApplied: files.length - pending.length };
    }
    const done = [];
    for (const f of pending) {
      log(`applying ${f.version} ...`);
      const statements = splitSql(prepare(f.text, dbName));
      for (const stmt of statements) await conn.query(stmt);
      const [[cols2]] = await conn.query("SELECT COUNT(*) AS c FROM information_schema.columns WHERE table_schema = ? AND table_name = 'schema_migrations' AND column_name = 'checksum'", [dbName]);
      if (cols2.c === 1) { hasSum = true; await conn.query('UPDATE schema_migrations SET checksum = ? WHERE version = ?', [f.checksum, f.version]); }
      done.push(f.version);
    }
    if (hasSum) for (const f of files) await conn.query('UPDATE schema_migrations SET checksum = ? WHERE version = ? AND checksum IS NULL', [f.checksum, f.version]);
    return { applied: done, pending: [], alreadyApplied: files.length - pending.length };
  } finally {
    if (conn) { try { await conn.query("SELECT RELEASE_LOCK('dukaandesk_migrate')"); } catch { /* ignore */ } await conn.end().catch(() => {}); }
  }
}

module.exports = { runMigrations, listMigrationFiles, MigrationError, sha256 };
