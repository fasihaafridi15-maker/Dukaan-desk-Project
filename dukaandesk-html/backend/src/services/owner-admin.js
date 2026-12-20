'use strict';
// Owner account administration. Used ONLY by scripts/owner-admin.js with the database ADMIN account (never by the web server).
// There is deliberately no HTTP route that creates or re-enables an owner. Passwords arrive as arguments, are hashed with
// bcrypt immediately and are never written anywhere.
const { validatePassword } = require('../utils/passwordPolicy');

class OwnerAdminError extends Error {}
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function ownerAdmin({ conn, passwords }) {
  async function purgeSessions(userId) {
    await conn.execute("DELETE FROM sessions WHERE CASE WHEN JSON_VALID(data) THEN JSON_UNQUOTE(JSON_EXTRACT(data, '$.ownerId')) = ? ELSE 0 END", [String(userId)]);
  }
  async function findByEmail(email) {
    const [rows] = await conn.execute('SELECT id, email, display_name, is_active FROM users WHERE email = ?', [String(email).trim().toLowerCase()]);
    if (!rows[0]) throw new OwnerAdminError('No owner account has that email');
    return rows[0];
  }
  return {
    // First-time setup. Refuses if ANY user row exists (active or not): duplicate setup is impossible, and the database
    // additionally allows only one active owner and only bcrypt hashes.
    async create({ email, displayName, password }) {
      email = String(email || '').trim().toLowerCase(); displayName = String(displayName || '').trim();
      if (!EMAIL.test(email) || email.length > 254) throw new OwnerAdminError('Enter a valid email address');
      if (displayName.length < 3 || displayName.length > 100) throw new OwnerAdminError('The display name must be 3 to 100 characters');
      const check = validatePassword(password, { email, displayName });
      if (!check.ok) throw new OwnerAdminError('Password refused: ' + check.issues.join('; '));
      const [[{ n }]] = await conn.query('SELECT COUNT(*) AS n FROM users');
      if (n > 0) throw new OwnerAdminError('An owner account already exists. Use reset-password, unlock, deactivate or activate instead.');
      const hash = await passwords.hash(password);
      const [res] = await conn.query('CALL sp_create_owner(?, ?, ?)', [email, hash, displayName]);   // also writes the owner.setup audit row
      return { id: res[0][0].user_id, email };
    },
    // Recovery path when the password is forgotten: admin only. Clears any lockout and ends all sessions.
    async resetPassword({ email, password }) {
      const u = await findByEmail(email);
      const check = validatePassword(password, { email: u.email, displayName: u.display_name });
      if (!check.ok) throw new OwnerAdminError('Password refused: ' + check.issues.join('; '));
      const hash = await passwords.hash(password);
      await conn.execute('UPDATE users SET password_hash = ?, password_changed_at = UTC_TIMESTAMP(), failed_login_attempts = 0, locked_until = NULL WHERE id = ?', [hash, u.id]);
      await purgeSessions(u.id);
      await conn.execute("INSERT INTO audit_logs (user_id, action, entity_type, entity_id) VALUES (?, 'owner.password_reset_admin', 'user', ?)", [u.id, String(u.id)]);
      return { id: u.id };
    },
    async unlock({ email }) {
      const u = await findByEmail(email);
      await conn.execute('UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?', [u.id]);
      await conn.execute("INSERT INTO audit_logs (user_id, action, entity_type, entity_id) VALUES (?, 'owner.unlock_admin', 'user', ?)", [u.id, String(u.id)]);
      return { id: u.id };
    },
    async deactivate({ email }) {
      const u = await findByEmail(email);
      await conn.execute('UPDATE users SET is_active = 0 WHERE id = ?', [u.id]);
      await purgeSessions(u.id);
      await conn.execute("INSERT INTO audit_logs (user_id, action, entity_type, entity_id) VALUES (?, 'owner.deactivate_admin', 'user', ?)", [u.id, String(u.id)]);
      return { id: u.id };
    },
    async activate({ email }) {
      const u = await findByEmail(email);
      await conn.execute('UPDATE users SET is_active = 1, failed_login_attempts = 0, locked_until = NULL WHERE id = ?', [u.id]);
      await conn.execute("INSERT INTO audit_logs (user_id, action, entity_type, entity_id) VALUES (?, 'owner.activate_admin', 'user', ?)", [u.id, String(u.id)]);
      return { id: u.id };
    },
  };
}
module.exports = { ownerAdmin, OwnerAdminError };
