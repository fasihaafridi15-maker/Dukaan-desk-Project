'use strict';
// Reads and validates environment variables once, at startup. Secrets never leave this process.
const path = require('node:path');
const { z } = require('zod');

const BACKEND_ROOT = path.resolve(__dirname, '..', '..');

function loadDotenv() {
  // quiet: no banner. A missing .env is fine (variables may come from the real environment).
  require('dotenv').config({ path: path.join(BACKEND_ROOT, '.env'), quiet: true });
}

const bool = (def) => z.preprocess((v) => (v === undefined || v === '' ? def : String(v).toLowerCase() === 'true' ? true : String(v).toLowerCase() === 'false' ? false : v), z.boolean());
const int = (def, min, max) => z.preprocess((v) => (v === undefined || v === '' ? def : Number(v)), z.number().int().min(min).max(max));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: int(3000, 1, 65535),
  HOST: z.string().min(1).default('127.0.0.1'),
  DB_HOST: z.string().default('127.0.0.1'),
  DB_PORT: int(3306, 1, 65535),
  DB_SOCKET: z.string().optional().transform((v) => v || undefined),
  DB_NAME: z.string().regex(/^[A-Za-z0-9_]{1,64}$/, 'DB_NAME must be letters, digits and underscores'),
  DB_PUBLIC_USER: z.string().min(1),
  DB_PUBLIC_PASSWORD: z.string().min(1),
  DB_OWNER_USER: z.string().min(1),
  DB_OWNER_PASSWORD: z.string().min(1),
  DB_POOL_SIZE_PUBLIC: int(10, 1, 100),
  DB_POOL_SIZE_OWNER: int(5, 1, 50),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  SESSION_COOKIE_NAME: z.string().regex(/^[A-Za-z0-9._-]{1,40}$/).default('dd.sid'),
  SESSION_IDLE_MINUTES: int(120, 5, 1440),
  COOKIE_SECURE: bool(false),
  COOKIE_SAMESITE: z.enum(['strict', 'lax']).default('strict'),
  CORS_ORIGINS: z.string().optional().default(''),
  TRUST_PROXY: int(0, 0, 10),
  RATE_LIMIT_GENERAL_PER_MIN: int(300, 1, 100000),
  RATE_LIMIT_ORDERS_PER_HOUR: int(20, 1, 100000),
  RATE_LIMIT_ORDER_LOOKUP_PER_15MIN: int(60, 1, 100000),
  RATE_LIMIT_OWNER_PER_MIN: int(600, 1, 100000),
  BCRYPT_COST: int(12, 10, 15),
  LOGIN_MAX_ATTEMPTS: int(5, 3, 20),
  LOGIN_LOCK_MINUTES: int(15, 1, 1440),
  SESSION_ROTATE_MINUTES: int(30, 1, 720),
  RATE_LIMIT_LOGIN_IP_PER_15MIN: int(10, 1, 100000),
  RATE_LIMIT_LOGIN_EMAIL_PER_15MIN: int(10, 1, 100000),
  RATE_LIMIT_CSRF_PER_15MIN: int(60, 1, 100000),
  RATE_LIMIT_PASSWORD_CHANGE_PER_HOUR: int(10, 1, 100000),
  JSON_BODY_LIMIT: z.string().regex(/^\d+(kb|mb)$/i).default('50kb'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  FRONTEND_ROOT: z.string().optional().transform((v) => (v ? path.resolve(BACKEND_ROOT, v) : path.resolve(BACKEND_ROOT, '..'))),
});

class ConfigError extends Error {}

function parseOrigins(raw) {
  const list = String(raw || '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const o of list) {
    if (o === '*' || o.includes('*')) throw new ConfigError('CORS_ORIGINS must list exact origins; wildcards are refused');
    let u;
    try { u = new URL(o); } catch { throw new ConfigError(`CORS_ORIGINS contains an invalid origin: ${o}`); }
    if (u.origin !== o) throw new ConfigError(`CORS_ORIGINS entries must be bare origins like https://example.pk (got ${o})`);
  }
  return list;
}

function loadConfig(env = process.env) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    // names the offending variables, never prints their values
    const lines = parsed.error.issues.map((i) => `${i.path.join('.') || 'env'}: ${i.message}`);
    throw new ConfigError('Invalid configuration:\n  ' + lines.join('\n  '));
  }
  const e = parsed.data;
  const prod = e.NODE_ENV === 'production';
  const corsOrigins = parseOrigins(e.CORS_ORIGINS);
  for (const u of [e.DB_PUBLIC_USER, e.DB_OWNER_USER]) {
    if (u.toLowerCase() === 'root') throw new ConfigError('The running application must not use the MySQL root account');
  }
  if (e.DB_PUBLIC_USER === e.DB_OWNER_USER) throw new ConfigError('DB_PUBLIC_USER and DB_OWNER_USER must be different accounts');
  if (prod) {
    if (!e.COOKIE_SECURE) throw new ConfigError('COOKIE_SECURE must be true in production (serve over HTTPS)');
    if (/replace|change-me|example|password|secret/i.test(e.SESSION_SECRET)) throw new ConfigError('SESSION_SECRET still looks like a placeholder');
    if (/change-me/i.test(e.DB_PUBLIC_PASSWORD + e.DB_OWNER_PASSWORD)) throw new ConfigError('Database passwords still look like placeholders');
    if (e.BCRYPT_COST < 12) throw new ConfigError('BCRYPT_COST must be at least 12 in production');
    if (corsOrigins.some((o) => o.startsWith('http://'))) throw new ConfigError('In production CORS_ORIGINS must be https:// origins');
  }
  const db = (user, password, limit) => ({
    host: e.DB_HOST, port: e.DB_PORT, socketPath: e.DB_SOCKET, database: e.DB_NAME, user, password, connectionLimit: limit,
  });
  return Object.freeze({
    env: e.NODE_ENV, isProd: prod, port: e.PORT, host: e.HOST, backendRoot: BACKEND_ROOT, frontendRoot: e.FRONTEND_ROOT,
    dbName: e.DB_NAME,
    dbPublic: db(e.DB_PUBLIC_USER, e.DB_PUBLIC_PASSWORD, e.DB_POOL_SIZE_PUBLIC),
    dbOwner: db(e.DB_OWNER_USER, e.DB_OWNER_PASSWORD, e.DB_POOL_SIZE_OWNER),
    session: { secret: e.SESSION_SECRET, cookieName: e.SESSION_COOKIE_NAME, idleMs: e.SESSION_IDLE_MINUTES * 60_000, secure: e.COOKIE_SECURE, sameSite: e.COOKIE_SAMESITE },
    auth: { hashCost: e.BCRYPT_COST, maxAttempts: e.LOGIN_MAX_ATTEMPTS, lockMinutes: e.LOGIN_LOCK_MINUTES, rotateMs: e.SESSION_ROTATE_MINUTES * 60_000 },
    corsOrigins, trustProxy: e.TRUST_PROXY, jsonLimit: e.JSON_BODY_LIMIT, logLevel: e.LOG_LEVEL,
    limits: { general: e.RATE_LIMIT_GENERAL_PER_MIN, orders: e.RATE_LIMIT_ORDERS_PER_HOUR, orderLookup: e.RATE_LIMIT_ORDER_LOOKUP_PER_15MIN, owner: e.RATE_LIMIT_OWNER_PER_MIN,
      loginIp: e.RATE_LIMIT_LOGIN_IP_PER_15MIN, loginEmail: e.RATE_LIMIT_LOGIN_EMAIL_PER_15MIN, csrf: e.RATE_LIMIT_CSRF_PER_15MIN, passwordChange: e.RATE_LIMIT_PASSWORD_CHANGE_PER_HOUR },
  });
}

// Admin credentials exist only for command-line scripts (migrate, seed). The server never calls this.
function loadAdminDbConfig(env = process.env) {
  const s = z.object({
    DB_HOST: z.string().default('127.0.0.1'), DB_PORT: int(3306, 1, 65535), DB_SOCKET: z.string().optional().transform((v) => v || undefined),
    DB_NAME: z.string().regex(/^[A-Za-z0-9_]{1,64}$/),
    DB_ADMIN_USER: z.string().min(1, 'DB_ADMIN_USER is required for this script'),
    DB_ADMIN_PASSWORD: z.string().optional().default(''),
  }).safeParse(env);
  if (!s.success) throw new ConfigError('Invalid admin configuration:\n  ' + s.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n  '));
  const e = s.data;
  return { host: e.DB_HOST, port: e.DB_PORT, socketPath: e.DB_SOCKET, database: e.DB_NAME, user: e.DB_ADMIN_USER, password: e.DB_ADMIN_PASSWORD };
}

module.exports = { loadConfig, loadAdminDbConfig, loadDotenv, ConfigError, BACKEND_ROOT };
