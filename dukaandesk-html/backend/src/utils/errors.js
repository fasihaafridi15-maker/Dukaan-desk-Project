'use strict';
// Application errors carry a safe, client-facing message. Anything else becomes a generic 500.
class AppError extends Error {
  constructor(status, code, message, details) { super(message); this.status = status; this.code = code; this.details = details; this.expose = true; }
}
const badRequest = (m = 'Invalid request', details) => new AppError(400, 'BAD_REQUEST', m, details);
const unauthorized = (m = 'Authentication required') => new AppError(401, 'UNAUTHENTICATED', m);
const forbidden = (m = 'Not allowed') => new AppError(403, 'FORBIDDEN', m);
const notFound = (m = 'Not found') => new AppError(404, 'NOT_FOUND', m);
const conflict = (m = 'Conflict', code = 'CONFLICT') => new AppError(409, code, m);

// MySQL error numbers raised by the Phase 2A procedures/triggers -> safe HTTP errors.
const DB_RULES = {
  51001: [400, 'INVALID_INPUT'], 51002: [404, 'NOT_FOUND'], 51003: [409, 'STATUS_NOT_ALLOWED'], 51004: [409, 'INSUFFICIENT_STOCK'],
  51005: [409, 'PRODUCT_UNAVAILABLE'], 51007: [409, 'SUPPLIER_UNAVAILABLE'], 51041: [409, 'ALREADY_VOIDED'],
};
// Messages we are happy to show (written by us in SQL, contain no data).
const SAFE_DB_MESSAGES = new Set([51001, 51002, 51003, 51004, 51005, 51007, 51041]);

function fromDbError(err) {
  const n = err && err.errno;
  if (!n) return null;
  if (DB_RULES[n]) {
    const [status, code] = DB_RULES[n];
    return new AppError(status, code, SAFE_DB_MESSAGES.has(n) ? String(err.sqlMessage || 'Request not allowed') : 'Request not allowed');
  }
  if (n >= 51010 && n <= 51099) return new AppError(409, 'RULE_VIOLATION', 'This change is not allowed by the shop data rules');
  if (n === 1062) return new AppError(409, 'DUPLICATE', 'A record with the same unique value already exists');
  if (n === 1451 || n === 1452 || n === 1216 || n === 1217) return new AppError(409, 'RELATED_RECORD', 'This change conflicts with related records');
  if (n === 3819 || n === 1264 || n === 1265 || n === 1292 || n === 1366 || n === 1406 || n === 1048) return new AppError(422, 'DATA_REJECTED', 'A value was rejected by the shop data rules');
  return null;
}

module.exports = { AppError, badRequest, unauthorized, forbidden, notFound, conflict, fromDbError };
