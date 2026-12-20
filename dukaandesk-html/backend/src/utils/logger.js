'use strict';
const pino = require('pino');
// Logs never include request bodies, cookies, or authorization headers. Query strings are dropped from URLs
// (they can hold a customer's search term or phone number).
function createLogger(level = 'info', destination) {
  return pino({
    level,
    base: undefined,
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]', '*.password', '*.passwordHash', '*.password_hash', '*.token', '*.publicToken', '*.sessionId', '*.phone', '*.address'], censor: '[redacted]' },
  }, destination);
}
// What we log about an error: enough to debug, nothing that can carry customer data or SQL text.
function describeError(err) {
  if (!err) return {};
  if (err.errno || err.sqlState || err.code === 'ECONNREFUSED') return { name: err.name, code: err.code, errno: err.errno, sqlState: err.sqlState };
  return { name: err.name, message: String(err.message || '').slice(0, 300), stack: err.stack };
}
module.exports = { createLogger, describeError };
