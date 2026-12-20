'use strict';
const { AppError } = require('../utils/errors');
const { newCsrfToken, validToken } = require('../middleware/csrf');

const call = (fn) => new Promise((resolve, reject) => fn((e) => (e ? reject(e) : resolve())));
const regenerate = (req) => call((cb) => req.session.regenerate(cb));
const save = (req) => call((cb) => req.session.save(cb));
const destroy = (req) => call((cb) => req.session.destroy(cb));

function authController({ services, config }) {
  const auth = services.auth, audit = services.audit;
  const cookieOptions = { path: '/', httpOnly: true, secure: config.session.secure, sameSite: config.session.sameSite };
  const clearCookie = (res) => res.clearCookie(config.session.cookieName, cookieOptions);
  const publicOwner = (o) => ({ email: o.email, displayName: o.displayName });

  return {
    // Pre-login CSRF token. Creates a small anonymous session (nothing but the token) so login itself is protected.
    csrf: async (req, res) => {
      if (!validToken(req.session.csrfToken)) req.session.csrfToken = newCsrfToken();
      res.json({ data: { csrfToken: req.session.csrfToken } });
    },

    login: async (req, res) => {
      // A Secure cookie can only be set over HTTPS; refuse before looking at credentials rather than "succeed" without a session.
      if (config.session.secure && !req.secure) throw new AppError(400, 'HTTPS_REQUIRED', 'This request must use HTTPS');
      const { email, password } = req.valid.body;
      const r = await auth.authenticate(email, password);
      if (!r.ok) {
        await audit.recordAuth(req, 'auth.login_failed', r.userId, { reason: r.reason });
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');   // identical for every failure reason
      }
      await regenerate(req);   // new session id, old (possibly attacker-planted) one destroyed: prevents session fixation
      const now = Date.now();
      Object.assign(req.session, { ownerId: r.user.id, authenticatedAt: now, rotatedAt: now, csrfToken: newCsrfToken(), pwdChangedAt: r.user.passwordChangedAt });
      await save(req);
      await audit.recordAuth(req, 'auth.login', r.user.id, null);
      res.json({ data: { owner: publicOwner(r.user), csrfToken: req.session.csrfToken } });
    },

    // Session check + CSRF token delivery for page reloads. Rotates the session id when it is older than SESSION_ROTATE_MINUTES.
    session: async (req, res) => {
      const s = req.session;
      if (Date.now() - (s.rotatedAt ?? s.authenticatedAt) >= config.auth.rotateMs) {
        const keep = { ownerId: s.ownerId, authenticatedAt: s.authenticatedAt, pwdChangedAt: s.pwdChangedAt };
        await regenerate(req);
        Object.assign(req.session, keep, { rotatedAt: Date.now(), csrfToken: newCsrfToken() });
        await save(req);
      }
      res.json({ data: { owner: publicOwner(req.owner), csrfToken: req.session.csrfToken } });
    },

    logout: async (req, res) => {
      await audit.recordAuth(req, 'auth.logout', req.owner.id, null);
      await destroy(req);
      clearCookie(res);
      res.json({ data: { loggedOut: true } });
    },

    changePassword: async (req, res) => {
      const { currentPassword, newPassword } = req.valid.body;
      const r = await auth.changePassword({ userId: req.owner.id, currentPassword, newPassword });
      if (!r.ok) {
        await audit.recordAuth(req, 'auth.password_change_failed', req.owner.id, { reason: r.code.toLowerCase() });
        if (r.code === 'LOCKED') throw new AppError(429, 'RATE_LIMITED', 'Too many attempts. Please try again later.');
        if (r.code === 'BAD_CURRENT') throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'The current password is incorrect');
        if (r.code === 'NOT_ALLOWED') throw new AppError(403, 'FORBIDDEN', 'Not allowed');
        throw new AppError(400, 'WEAK_PASSWORD', 'The new password does not meet the requirements', r.issues.map((m) => ({ field: 'newPassword', message: m })));
      }
      await audit.recordAuth(req, 'auth.password_change', req.owner.id, null);
      await destroy(req);   // every session of this owner is gone (see service); the browser must log in again with the new password
      clearCookie(res);
      res.json({ data: { passwordChanged: true, reauthenticate: true } });
    },
  };
}
module.exports = { authController };
