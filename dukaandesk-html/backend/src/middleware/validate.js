'use strict';
const { AppError } = require('../utils/errors');
const BODY_METHODS = new Set(['POST', 'PATCH', 'PUT']);

// validate({ params, query, body }): zod schemas. Unknown fields are rejected by the schemas (.strict()),
// which is what prevents mass assignment. Results land in req.valid.{params,query,body}.
function validate(schemas = {}) {
  return (req, res, next) => {
    if (schemas.body && BODY_METHODS.has(req.method) && !req.is('application/json')) return next(new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send the request as application/json'));
    const valid = {};
    for (const key of ['params', 'query', 'body']) {
      const schema = schemas[key];
      if (!schema) continue;
      const source = key === 'body' ? (req.body === undefined ? {} : req.body) : req[key];
      const r = schema.safeParse(source);
      if (!r.success) {
        const details = r.error.issues.slice(0, 20).map((i) => ({ field: i.path.join('.') || key, message: i.message }));   // never echoes the submitted value
        return next(new AppError(400, 'VALIDATION_FAILED', 'Some fields are invalid', details));
      }
      valid[key] = r.data;
    }
    req.valid = valid;
    next();
  };
}
module.exports = { validate };
