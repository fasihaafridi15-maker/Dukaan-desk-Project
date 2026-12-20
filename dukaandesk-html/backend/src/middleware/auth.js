'use strict';
// SERVER-SIDE SESSION STORE (MySQL). The guard lives in guard.js and CSRF in csrf.js; both are re-exported here.
// Sessions are created only by POST /api/auth/login (see controllers/auth.controller.js).
const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const crypto = require('node:crypto');

function createSession({ config, ownerPool }) {
  const store = new MySQLStore({
    clearExpired: true, checkExpirationInterval: 15 * 60_000, expiration: config.session.idleMs,
    createDatabaseTable: false, endConnectionOnClose: false,   // table comes from migration 005; the pool is ours to close
    schema: { tableName: 'sessions', columnNames: { session_id: 'session_id', expires: 'expires', data: 'data' } },
  }, ownerPool);
  const middleware = session({
    name: config.session.cookieName, secret: config.session.secret, store,
    resave: false, saveUninitialized: false,   // no cookie is issued to visitors who have nothing in their session
    rolling: true, unset: 'destroy', proxy: config.trustProxy > 0 ? true : undefined,
    cookie: { httpOnly: true, secure: config.session.secure, sameSite: config.session.sameSite, maxAge: config.session.idleMs, path: '/' },
    genid: () => crypto.randomBytes(32).toString('hex'),
  });
  return { middleware, store };
}

const { requireOwner, ABSOLUTE_SESSION_MS } = require('./guard');
const { csrfProtection } = require('./csrf');
module.exports = { createSession, requireOwner, csrfProtection, ABSOLUTE_SESSION_MS };
