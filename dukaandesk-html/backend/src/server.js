'use strict';
const { loadDotenv, loadConfig, ConfigError } = require('./config');
const { createLogger, describeError } = require('./utils/logger');
const { createPools } = require('./database/pool');
const { startupCheck } = require('./database/startup-check');
const { createApp } = require('./app');

async function main() {
  loadDotenv();
  let config;
  try { config = loadConfig(); } catch (e) {
    if (e instanceof ConfigError) { console.error(e.message); process.exit(1); }
    throw e;
  }
  const logger = createLogger(config.logLevel);
  const pools = createPools(config, { onSessionError: (e) => logger.error({ err: describeError(e) }, 'could not initialise a database connection') });
  const problems = await startupCheck({ ...pools, config });
  if (problems.length) {
    for (const p of problems) logger.fatal(p);
    await pools.close();
    process.exit(1);
  }
  if (config.isProd && config.trustProxy === 0) logger.warn('Production without TRUST_PROXY: behind an HTTPS reverse proxy set TRUST_PROXY=1, otherwise logins are refused (HTTPS_REQUIRED)');
  const { app, closeSessionStore } = createApp({ config, pools, logger });
  const server = app.listen(config.port, config.host, () => logger.info({ host: config.host, port: config.port, env: config.env }, 'DukaanDesk API listening'));
  server.requestTimeout = 30_000; server.headersTimeout = 15_000; server.keepAliveTimeout = 5_000;
  let closing = false;
  const shutdown = (signal) => {
    if (closing) return; closing = true;
    logger.info({ signal }, 'shutting down');
    server.close(async () => { closeSessionStore(); await pools.close(); process.exit(0); });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (e) => { logger.error({ err: describeError(e) }, 'unhandled rejection'); });
}
main().catch((e) => { console.error('Fatal startup error:', e && e.code ? e.code : e && e.message); process.exit(1); });
