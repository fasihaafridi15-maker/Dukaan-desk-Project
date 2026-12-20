'use strict';
const crypto = require('node:crypto');
const { forbidden } = require('../utils/errors');

const newCsrfToken = () => crypto.randomBytes(32).toString('hex');
const validToken = (t) => typeof t === 'string' && t.length >= 32;

function safeEqual(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// CSRF for cookie sessions: per-session token in X-CSRF-Token + Origin check (+ Sec-Fetch-Site when no Origin is sent).
// Safe methods pass. Fails closed when the session has no usable token.
function csrfProtection({ config }) {
  const allowed = new Set(config.corsOrigins);
  return function csrfGuard(req, res, next) {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if (origin) {
      if (!allowed.has(origin) && origin !== `${req.protocol}://${req.get('host')}`) return next(forbidden('Cross-site request refused'));
    } else {
      const site = req.get('sec-fetch-site');
      if (site && site !== 'same-origin' && site !== 'none') return next(forbidden('Cross-site request refused'));
    }
    const expected = req.session && req.session.csrfToken;
    const given = req.get('x-csrf-token');
    if (!validToken(expected) || typeof given !== 'string' || !safeEqual(expected, given)) return next(forbidden('Missing or invalid CSRF token'));
    next();
  };
}
module.exports = { csrfProtection, newCsrfToken, validToken, safeEqual };
