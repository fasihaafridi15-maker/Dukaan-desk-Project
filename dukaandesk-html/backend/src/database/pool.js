'use strict';
const mysql = require('mysql2/promise');

const STRICT_MODE = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION,ONLY_FULL_GROUP_BY';

// Every connection is forced to UTC and strict mode before it is used.
// Phase 2A stores times in UTC and relies on this; table defaults follow the session time zone.
function createPool(options, { onSessionError } = {}) {
  const pool = mysql.createPool({
    host: options.host, port: options.port, socketPath: options.socketPath, user: options.user, password: options.password, database: options.database,
    connectionLimit: options.connectionLimit, waitForConnections: true, queueLimit: 200, connectTimeout: 10_000,
    charset: 'utf8mb4', timezone: 'Z', dateStrings: true, decimalNumbers: true, supportBigNumbers: true, bigNumberStrings: false,
    multipleStatements: false, // one statement per call: a stray ";" in input can never run a second statement
    enableKeepAlive: true,
  });
  pool.pool.on('connection', (conn) => {
    conn.query(`SET time_zone='+00:00', SESSION sql_mode='${STRICT_MODE}', SESSION max_execution_time=15000`, (err) => {
      if (err) { conn.destroy(); if (onSessionError) onSessionError(err); }
    });
  });
  return pool;
}

function createPools(config, hooks) {
  const publicPool = createPool(config.dbPublic, hooks);
  const ownerPool = createPool(config.dbOwner, hooks);
  return { publicPool, ownerPool, async close() { await Promise.allSettled([publicPool.end(), ownerPool.end()]); } };
}

// Runs a stored procedure with bound parameters. Returns the list of result sets (each an array of rows).
const PROC_NAME = /^sp_[a-z_]{3,60}$/;
async function callProc(pool, name, params = []) {
  if (!PROC_NAME.test(name)) throw new Error('internal: invalid procedure name');
  const marks = params.map(() => '?').join(',');
  const [res] = await pool.execute(`CALL ${name}(${marks})`, params.map((p) => (p === undefined ? null : p)));
  return Array.isArray(res) ? res.filter(Array.isArray) : [];
}

module.exports = { createPool, createPools, callProc, STRICT_MODE };
