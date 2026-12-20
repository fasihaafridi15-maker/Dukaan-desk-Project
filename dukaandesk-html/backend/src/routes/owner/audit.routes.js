'use strict';
const { createRouter } = require('../registry');
const { validate } = require('../../middleware/validate');
const v = require('../../validators/settings.validators');
function auditRoutes(ctx) {
  const r = createRouter(ctx.registry, 'owner', '/api/owner/audit-logs'); const c = ctx.controllers.settings;
  r.get('/', { summary: 'Read the audit log (read-only; rows can never be edited or deleted).', query: 'action, page, limit', response: '{ data: [{ id, action, entityType, entityId, details, ip, by, at }], meta }' }, validate(v.audit), c.auditLogs);
  return r.router;
}
module.exports = { auditRoutes };
