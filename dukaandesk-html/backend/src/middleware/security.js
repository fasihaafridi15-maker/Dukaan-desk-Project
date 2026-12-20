'use strict';
const helmet = require('helmet');
const cors = require('cors');
const express = require('express');
const { AppError } = require('../utils/errors');

function securityHeaders() {
  // API-only server: the strictest CSP is fine (it never serves pages).
  return helmet({
    contentSecurityPolicy: { useDefaults: false, directives: { 'default-src': ["'none'"], 'frame-ancestors': ["'none'"], 'base-uri': ["'none'"], 'form-action': ["'none'"] } },
    crossOriginResourcePolicy: { policy: 'same-site' },
    referrerPolicy: { policy: 'no-referrer' },
    hsts: { maxAge: 15552000, includeSubDomains: true },
  });
}

// Exact-origin allowlist. No wildcard, and credentials are only ever allowed for listed origins.
function corsPolicy(allowlist) {
  const allowed = new Set(allowlist);
  return cors({
    origin(origin, cb) { cb(null, !origin || allowed.has(origin)); },   // no Origin header = same-origin or non-browser client
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
    maxAge: 600,
    optionsSuccessStatus: 204,
  });
}

function jsonBody(limit) {
  return express.json({ limit, strict: true, type: ['application/json'] });
}

// Every API response is private and uncacheable (customer data, owner data, tokens).
function noStore(req, res, next) { res.set('Cache-Control', 'no-store'); res.set('Pragma', 'no-cache'); next(); }

function methodGuard(req, res, next) {
  if (!['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next(new AppError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed'));
  next();
}
module.exports = { securityHeaders, corsPolicy, jsonBody, noStore, methodGuard };
