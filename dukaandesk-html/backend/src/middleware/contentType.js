'use strict';
const { AppError } = require('../utils/errors');
// A POST/PUT/PATCH that carries a body must say it is JSON. Blocks HTML-form and text/plain cross-site posts.
function requireJsonBody(req, res, next) {
  if (!['POST', 'PUT', 'PATCH'].includes(req.method)) return next();
  const len = req.headers['content-length'];
  const hasBody = (len !== undefined && len !== '0') || req.headers['transfer-encoding'] !== undefined;
  if (hasBody && !req.is('application/json')) return next(new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send the request as application/json'));
  next();
}
module.exports = { requireJsonBody };
