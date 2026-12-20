'use strict';
const pinoHttp = require('pino-http');
const crypto = require('node:crypto');
const { safePath } = require('../utils/safePath');
function requestLogger(logger) {
  return pinoHttp({
    logger,
    genReqId: (req, res) => { const id = crypto.randomUUID(); res.setHeader('X-Request-Id', id); return id; },
    serializers: {
      req: (req) => ({ id: req.id, method: req.method, path: safePath(req.url) }),
      res: (res) => ({ statusCode: res.statusCode }),
    },
    customLogLevel: (req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
    autoLogging: { ignore: (req) => req.url === '/api/health' },
  });
}
module.exports = { requestLogger };
