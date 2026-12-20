'use strict';
const express = require('express');
// Every route is registered through here so tests and the API docs can list ALL routes and what each one requires.
// access: 'public' (no login) or 'owner' (needs an owner session; the router also has the guard mounted first).
function createRouter(registry, access, base) {
  const router = express.Router();
  const api = { router, base, access };
  for (const method of ['get', 'post', 'patch', 'put', 'delete']) {
    api[method] = (path, meta, ...handlers) => {
      registry.push({ access, method: method.toUpperCase(), path: (base + (path === '/' ? '' : path)) || '/', meta });
      router[method](path, ...handlers);
    };
  }
  return api;
}
module.exports = { createRouter };
