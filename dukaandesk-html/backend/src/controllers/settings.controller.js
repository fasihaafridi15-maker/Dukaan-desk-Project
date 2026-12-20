'use strict';
function settingsController({ services }) {
  const s = services.settings, a = services.audit;
  return {
    get: async (req, res) => res.json({ data: await s.get() }),
    update: async (req, res) => { const x = await s.update(req.valid.body); await a.record(req, 'settings.update', 'settings', 1, { fields: Object.keys(req.valid.body) }); res.json({ data: x }); },
    auditLogs: async (req, res) => { const r = await s.auditLogs(req.valid.query); const { page, limit } = req.valid.query; res.json({ data: r.items, meta: { page, limit, total: r.total } }); },
  };
}
module.exports = { settingsController };
