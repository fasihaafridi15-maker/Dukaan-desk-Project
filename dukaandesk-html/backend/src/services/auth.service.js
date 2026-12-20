'use strict';
const { createPasswordService } = require('./passwords');
const { validatePassword } = require('../utils/passwordPolicy');

// Owner authentication. Uses the limited owner database account only: it may read users, run sp_login_failed /
// sp_login_succeeded, change its own password hash, and manage the sessions table. It cannot create users.
function authService({ config, logger, ownerPool, passwords }) {
  const pw = passwords || createPasswordService({ cost: config.auth.hashCost });
  const { maxAttempts, lockMinutes } = config.auth;

  // Always performs exactly one bcrypt comparison, whether or not the account exists, is locked or is inactive, so
  // response time and body do not reveal which accounts exist. Locked accounts are compared against the dummy hash,
  // so a correct password cannot unlock them and a failure during the lock does not extend it.
  async function authenticate(email, password) {
    const [rows] = await ownerPool.execute(
      `SELECT id, email, password_hash, display_name, role, is_active, password_changed_at,
              (locked_until IS NOT NULL AND locked_until > UTC_TIMESTAMP()) AS is_locked
         FROM users WHERE email = ?`, [email]);
    const u = rows[0];
    const active = !!u && u.role === 'owner' && Number(u.is_active) === 1;
    const locked = !!u && Number(u.is_locked) === 1;
    const eligible = active && !locked;
    const match = await pw.verify(password, eligible ? u.password_hash : await pw.dummyHash());
    if (eligible && match) {
      await ownerPool.execute('CALL sp_login_succeeded(?)', [u.id]);
      return { ok: true, user: { id: u.id, email: u.email, displayName: u.display_name, passwordChangedAt: u.password_changed_at } };
    }
    if (eligible) await ownerPool.execute('CALL sp_login_failed(?, ?, ?)', [u.id, maxAttempts, lockMinutes]);
    const reason = !u ? 'unknown_account' : !active ? 'inactive' : locked ? 'locked' : 'bad_password';
    return { ok: false, reason, userId: u ? u.id : null };
  }

  // Removes every stored session that belongs to this owner.
  async function destroyOwnerSessions(userId) {
    await ownerPool.execute(
      "DELETE FROM sessions WHERE CASE WHEN JSON_VALID(data) THEN JSON_UNQUOTE(JSON_EXTRACT(data, '$.ownerId')) = ? ELSE 0 END",
      [String(userId)]);
  }

  async function changePassword({ userId, currentPassword, newPassword }) {
    const [rows] = await ownerPool.execute(
      `SELECT id, email, password_hash, display_name, is_active,
              (locked_until IS NOT NULL AND locked_until > UTC_TIMESTAMP()) AS is_locked FROM users WHERE id = ?`, [userId]);
    const u = rows[0];
    if (!u || Number(u.is_active) !== 1) return { ok: false, code: 'NOT_ALLOWED' };
    if (Number(u.is_locked) === 1) return { ok: false, code: 'LOCKED' };
    if (!(await pw.verify(currentPassword, u.password_hash))) {
      await ownerPool.execute('CALL sp_login_failed(?, ?, ?)', [u.id, maxAttempts, lockMinutes]);   // a stolen session cannot guess the password for free
      return { ok: false, code: 'BAD_CURRENT' };
    }
    if (newPassword === currentPassword) return { ok: false, code: 'SAME', issues: ['Choose a password different from the current one'] };
    const check = validatePassword(newPassword, { email: u.email, displayName: u.display_name });
    if (!check.ok) return { ok: false, code: 'WEAK', issues: check.issues };
    const hash = await pw.hash(newPassword);
    await ownerPool.execute('UPDATE users SET password_hash = ?, password_changed_at = UTC_TIMESTAMP() WHERE id = ?', [hash, u.id]);
    // The guard also rejects older sessions by password_changed_at, so a failure here cannot leave an old session usable.
    try { await destroyOwnerSessions(u.id); } catch (e) { logger.error({ err: { code: e && e.code, errno: e && e.errno } }, 'could not purge sessions after password change'); }
    return { ok: true };
  }
  return { authenticate, changePassword, destroyOwnerSessions };
}
module.exports = { authService };
