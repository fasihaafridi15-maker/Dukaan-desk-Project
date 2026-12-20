'use strict';
const express = require('express');
const { securityHeaders, corsPolicy, jsonBody, noStore, methodGuard } = require('./middleware/security');
const { createLimiters } = require('./middleware/rateLimit');
const { createSession, requireOwner, csrfProtection } = require('./middleware/auth');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const { requestLogger } = require('./middleware/requestLogger');
const { createServices } = require('./services');
const { createControllers } = require('./controllers');
const { publicRoutes } = require('./routes/public');
const { ownerRoutes } = require('./routes/owner');
const { authRoutes } = require('./routes/auth');
const { requireJsonBody } = require('./middleware/contentType');

function createApp({ config, pools, logger }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  if (config.trustProxy > 0) app.set('trust proxy', config.trustProxy);

  const registry = [];
  const limiters = createLimiters(config.limits);
  const services = createServices({ config, logger, publicPool: pools.publicPool, ownerPool: pools.ownerPool });
  const controllers = createControllers({ services, config, logger });
  const ctx = { config, logger, registry, limiters, services, controllers, pools };

  app.use(requestLogger(logger));
  app.use(securityHeaders());
  app.use(corsPolicy(config.corsOrigins));
  app.use(methodGuard);
  app.use(noStore);

  registry.push({ access: 'public', method: 'GET', path: '/api/health', meta: { summary: 'Liveness and database check. Reveals nothing about the system.', response: '200 { status: "ok" } or 503 { status: "unavailable" }' } });
  app.get('/api/health', async (req, res) => {
    try { await pools.publicPool.query('SELECT 1'); res.json({ status: 'ok' }); } catch { res.status(503).json({ status: 'unavailable' }); }
  });

  app.use('/api', limiters.general);
  app.use('/api', jsonBody(config.jsonLimit));

  // PUBLIC: no session middleware at all, so visitors never receive or send a session cookie.
  app.use('/api/public', publicRoutes(ctx));

  const { middleware: sessionMiddleware, store } = createSession({ config, ownerPool: pools.ownerPool });

  // AUTH: login, logout, session check, password change. Its own guards are mounted inside routes/auth.
  app.use('/api/auth', sessionMiddleware, authRoutes(ctx));

  // OWNER: deny by default. Order matters: session -> owner rate limit -> owner guard (401) -> CSRF (403) -> JSON-only bodies -> routes.
  app.use('/api/owner', sessionMiddleware, limiters.owner, requireOwner({ ownerPool: pools.ownerPool }), csrfProtection({ config }), requireJsonBody, ownerRoutes(ctx));

  app.use(notFoundHandler);
  app.use(errorHandler(logger));
  return { app, registry, closeSessionStore: () => { try { store.close(); } catch { /* already closed */ } } };
}
module.exports = { createApp };
