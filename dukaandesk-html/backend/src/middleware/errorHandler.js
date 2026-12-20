'use strict';
const { AppError, fromDbError, notFound } = require('../utils/errors');
const { describeError } = require('../utils/logger');
const { safePath } = require('../utils/safePath');

function notFoundHandler(req, res, next) { next(notFound('Endpoint not found')); }

function errorHandler(logger) {
  return (err, req, res, next) => {
    if (res.headersSent) return next(err);
    let e = err instanceof AppError ? err : fromDbError(err);
    if (!e) {
      if (err && err.type === 'entity.parse.failed') e = new AppError(400, 'MALFORMED_JSON', 'The request body is not valid JSON');
      else if (err && err.type === 'entity.too.large') e = new AppError(413, 'PAYLOAD_TOO_LARGE', 'The request body is too large');
      else if (err && err.type === 'encoding.unsupported') e = new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported encoding');
    }
    if (e && !(err instanceof AppError) && err && err.errno) logger.warn({ reqId: req.id, db: describeError(err) }, 'database rule rejected a request');
    if (!e) {
      logger.error({ reqId: req.id, method: req.method, path: safePath(req.originalUrl || req.path), err: describeError(err) }, 'unhandled error');
      e = new AppError(500, 'INTERNAL_ERROR', 'Something went wrong. Please try again later.');
    }
    const body = { error: { code: e.code, message: e.message, requestId: req.id } };
    if (e.details) body.error.details = e.details;
    res.status(e.status).json(body);
  };
}
module.exports = { errorHandler, notFoundHandler };
