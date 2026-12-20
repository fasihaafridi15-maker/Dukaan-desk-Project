'use strict';
const crypto = require('node:crypto');
const { rateLimit } = require('express-rate-limit');
const { AppError } = require('../utils/errors');

// In-memory counters: correct for one server process. Several processes would need a shared store (documented limitation).
function limiter({ windowMs, limit, ...extra }) {
  return rateLimit({
    windowMs, limit, standardHeaders: 'draft-7', legacyHeaders: false, ...extra,
    handler: (req, res, next) => next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.')),
  });
}
// Per-account key for login throttling: a hash of the submitted email, so the counter never holds the address itself.
const emailKey = (req) => {
  const e = req.body && typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 254) : '';
  return 'email:' + crypto.createHash('sha256').update(e).digest('hex');
};
function createLimiters(limits) {
  const FIFTEEN = 15 * 60_000;
  return {
    general: limiter({ windowMs: 60_000, limit: limits.general }),
    orders: limiter({ windowMs: 60 * 60_000, limit: limits.orders }),
    orderLookup: limiter({ windowMs: 15 * 60_000, limit: limits.orderLookup }),
    owner: limiter({ windowMs: 60_000, limit: limits.owner }),
    // Login: failed attempts only count (skipSuccessfulRequests), once per client IP and once per submitted email.
    loginIp: limiter({ windowMs: FIFTEEN, limit: limits.loginIp ?? 10, skipSuccessfulRequests: true }),
    loginEmail: limiter({ windowMs: FIFTEEN, limit: limits.loginEmail ?? 10, skipSuccessfulRequests: true, keyGenerator: emailKey }),
    authCsrf: limiter({ windowMs: FIFTEEN, limit: limits.csrf ?? 60 }),
    passwordChange: limiter({ windowMs: 60 * 60_000, limit: limits.passwordChange ?? 10 }),
  };
}
module.exports = { createLimiters, emailKey };
