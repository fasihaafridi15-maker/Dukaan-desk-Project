'use strict';
const { describeError } = require('../utils/logger');
// Writes who-did-what rows. Callers pass small whitelisted objects (ids, status names, amounts): never passwords,
// tokens, session ids or customer details. A failed audit write is logged but does not undo the business action
// (the procedures already committed); this is documented as a limitation.
function auditService({ ownerPool, logger }) {
  return {
    record: (req, action, entityType, entityId, details) => write(req, req.owner ? req.owner.id : null, action, entityType, entityId, details),
    // Security events (login, failed login, logout, password change). userId is explicit because there may be no owner on the request.
    // Callers pass only fixed reason codes: never the attempted email, password, cookie, token or session id.
    recordAuth: (req, action, userId, details) => write(req, userId ?? null, action, 'user', userId ?? null, details),
  };
  async function write(req, userId, action, entityType, entityId, details) {
      try {
        await ownerPool.execute(
          'INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details, ip_address, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [userId, String(action).slice(0, 60), entityType ?? null, entityId != null ? String(entityId).slice(0, 40) : null,
            details ? JSON.stringify(details) : null, String(req.ip || '').slice(0, 45) || null, String(req.get('user-agent') || '').slice(0, 255) || null]);
      } catch (e) { logger.error({ reqId: req.id, action, err: describeError(e) }, 'audit log write failed'); }
  }
}
module.exports = { auditService };
