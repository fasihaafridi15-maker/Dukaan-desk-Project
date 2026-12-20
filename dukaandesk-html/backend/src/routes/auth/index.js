'use strict';
const express = require('express');
const { createRouter } = require('../registry');
const { validate } = require('../../middleware/validate');
const { requireOwner, csrfProtection } = require('../../middleware/auth');
const { requireJsonBody } = require('../../middleware/contentType');
const v = require('../../validators/auth.validators');

// /api/auth/*  — access classes in the route registry:
//   'auth'    : usable without an owner session (CSRF token bootstrap, login)
//   'session' : needs an authenticated owner session (+ CSRF for writes); the guards are mounted FIRST on that router,
//               so a route added there cannot be reached without them. Unknown /api/auth paths answer 401.
function authRoutes(ctx) {
  const { limiters, controllers, config, pools } = ctx;
  const c = controllers.auth;
  const open = createRouter(ctx.registry, 'auth', '/api/auth');
  const closed = createRouter(ctx.registry, 'session', '/api/auth');
  closed.router.use(requireOwner({ ownerPool: pools.ownerPool }), csrfProtection({ config }), requireJsonBody);

  open.get('/csrf', { summary: 'Get a CSRF token before login. Creates a small anonymous session cookie that holds only this token.', response: '{ data: { csrfToken } }', rateLimit: '60 per 15 minutes per IP' }, limiters.authCsrf, validate({ query: v.noQuery }), c.csrf);
  open.post('/login', { summary: 'Owner login. Needs the X-CSRF-Token from GET /api/auth/csrf. The session id is regenerated on success.', body: '{ email, password }', response: '200 { data: { owner: { email, displayName }, csrfToken } } and a Set-Cookie session cookie (HttpOnly)', errors: '401 INVALID_CREDENTIALS (same message for unknown email, wrong password, locked or deactivated account), 403 FORBIDDEN (CSRF), 400 HTTPS_REQUIRED, 429 RATE_LIMITED', rateLimit: 'failed attempts: 10 per 15 minutes per IP and 10 per 15 minutes per email; account lock after 5 failures for 15 minutes' },
    limiters.loginIp, limiters.loginEmail, requireJsonBody, csrfProtection({ config }), validate(v.login), c.login);
  closed.get('/session', { summary: 'Who is logged in, plus a fresh copy of the CSRF token (use after a page reload). May rotate the session id.', response: '{ data: { owner: { email, displayName }, csrfToken } }', errors: '401 UNAUTHENTICATED' }, validate({ query: v.noQuery }), c.session);
  closed.post('/logout', { summary: 'Log out: destroys the server-side session and clears the cookie.', response: '{ data: { loggedOut: true } }', errors: '401, 403 (CSRF)' }, c.logout);
  closed.post('/change-password', { summary: 'Change the owner password. Destroys every session of the owner, including this one; log in again afterwards.', body: '{ currentPassword, newPassword }', response: '{ data: { passwordChanged: true, reauthenticate: true } }', errors: '400 INVALID_CURRENT_PASSWORD / WEAK_PASSWORD, 401, 403, 429', rateLimit: '10 per hour per IP; wrong current passwords count toward the account lockout' }, limiters.passwordChange, validate(v.changePassword), c.changePassword);

  const root = express.Router();
  root.use(open.router);
  root.use(closed.router);
  return root;
}
module.exports = { authRoutes };
