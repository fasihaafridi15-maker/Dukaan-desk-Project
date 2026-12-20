'use strict';
// OWNER GUARD. Deny by default. Re-checks the user in the database on every request.
// Session contract (written by POST /api/auth/login after session.regenerate()):
//   ownerId, authenticatedAt (ms), csrfToken (>=32 chars), rotatedAt (ms), pwdChangedAt (users.password_changed_at as read at login)
// pwdChangedAt is compared when present: a password change makes every older session invalid even if its row was not deleted.
// (Sessions written by the Phase 2B test helper do not carry it; only login can create real sessions.)
const { unauthorized } = require('../utils/errors');
const ABSOLUTE_SESSION_MS = 12 * 60 * 60 * 1000;

function requireOwner({ ownerPool }) {
  return async function requireOwnerGuard(req, res, next) {
    const s = req.session;
    const destroy = () => new Promise((resolve) => (s && s.destroy ? s.destroy(() => resolve()) : resolve()));
    if (!s || !Number.isSafeInteger(s.ownerId) || s.ownerId < 1 || !Number.isFinite(s.authenticatedAt)) return next(unauthorized());
    if (Date.now() - s.authenticatedAt > ABSOLUTE_SESSION_MS) { await destroy(); return next(unauthorized('Session expired')); }
    const [rows] = await ownerPool.execute('SELECT id, email, display_name, role, is_active, password_changed_at FROM users WHERE id = ?', [s.ownerId]);
    const u = rows[0];
    if (!u || u.is_active !== 1 || u.role !== 'owner') { await destroy(); return next(unauthorized()); }
    if (Object.prototype.hasOwnProperty.call(s, 'pwdChangedAt') && s.pwdChangedAt !== u.password_changed_at) { await destroy(); return next(unauthorized()); }
    req.owner = Object.freeze({ id: u.id, email: u.email, displayName: u.display_name });
    next();
  };
}
module.exports = { requireOwner, ABSOLUTE_SESSION_MS };
