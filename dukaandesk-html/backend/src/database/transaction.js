'use strict';
// For multi-statement work done by the backend itself (for example a product plus its image rows).
// Stored procedures manage their own transaction, so never call one inside withTransaction.
async function withTransaction(pool, fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try { await conn.rollback(); } catch { /* connection already gone */ }
    throw err;
  } finally {
    conn.release();
  }
}
module.exports = { withTransaction };
