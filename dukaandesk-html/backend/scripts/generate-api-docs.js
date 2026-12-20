#!/usr/bin/env node
'use strict';
// Builds docs/API.md from the route registry (so every route is documented) plus the captured real examples.
const fs = require('node:fs');
const path = require('node:path');
const { publicRoutes } = require('../src/routes/public');
const { ownerRoutes } = require('../src/routes/owner');
const { authRoutes } = require('../src/routes/auth');

const noop = () => {};
const controllers = new Proxy({}, { get: () => new Proxy({}, { get: () => noop }) });
const registry = [];
const limiters = new Proxy({}, { get: () => noop });
const ctx = { registry, controllers, limiters, config: { corsOrigins: [] }, pools: { ownerPool: {} } };
registry.push({ access: 'public', method: 'GET', path: '/api/health', meta: { summary: 'Liveness and database check. Reveals nothing about the system.', response: '200 { "status": "ok" } or 503 { "status": "unavailable" }' } });
publicRoutes(ctx); authRoutes(ctx); ownerRoutes(ctx);

const groupOf = (p) => (p.startsWith('/api/public') || p === '/api/health' ? 'Public (no login)' : p.startsWith('/api/auth') ? 'Authentication' : 'Owner (login required)');
const ACCESS = { public: 'public', auth: 'auth (no session needed)', session: '**owner session**', owner: '**owner**' };
const sec = (p) => p.replace('/api/owner/', '').split('/')[0] || 'root';
let md = fs.readFileSync(path.join(__dirname, '..', 'docs', 'API-intro.md'), 'utf8') + '\n';
const index = registry.map((r) => `| ${r.method} | \`${r.path}\` | ${ACCESS[r.access]} | ${r.meta.summary.split('. ')[0].replace(/\.$/, '')} |`);
md += '## Endpoint index\n\n| Method | Path | Access | Purpose |\n|---|---|---|---|\n' + index.join('\n') + '\n\n';
for (const group of ['Public (no login)', 'Authentication', 'Owner (login required)']) {
  md += `## ${group}\n\n`;
  let last = '';
  for (const r of registry.filter((x) => groupOf(x.path) === group)) {
    if (group.startsWith('Owner') && sec(r.path) !== last) { last = sec(r.path); md += `### ${last[0].toUpperCase() + last.slice(1).replace(/-/g, ' ')}\n\n`; }
    md += `#### \`${r.method} ${r.path}\`\n\n${r.meta.summary}\n\n`;
    const AUTHN = { public: 'none', auth: 'none for the request itself; writes still need the pre-login `X-CSRF-Token` (from `GET /api/auth/csrf`) and an allowed Origin', session: 'owner session cookie (from login); non-GET requests also need the `X-CSRF-Token` header and a JSON body', owner: 'owner session cookie (from `POST /api/auth/login`); non-GET requests also need the `X-CSRF-Token` header and a JSON body. Without a valid session the answer is always `401`' };
    md += `- **Authentication:** ${AUTHN[r.access]}\n`;
    md += `- **Authorization:** ${r.access === 'public' ? 'public: returns only customer-safe fields' : r.access === 'auth' ? 'anyone may call it; it can only create a session for the one owner account' : 'owner only (single-shop owner role), re-checked in the database on every request'}\n`;
    if (r.meta.query) md += `- **Query parameters:** ${r.meta.query}\n`;
    if (r.meta.body) md += `- **Request body (JSON, unknown fields are rejected):** \`${r.meta.body}\`\n`;
    md += `- **Response:** \`${r.meta.response}\`\n`;
    if (r.meta.errors) md += `- **Errors:** ${r.meta.errors}\n`;
    if (r.meta.rateLimit) md += `- **Rate limit:** ${r.meta.rateLimit}\n`;
    md += '\n';
  }
}
const exFile = path.join(__dirname, '..', 'docs', 'api-examples.json');
if (fs.existsSync(exFile)) {
  md += '## Real examples\n\nCaptured from the running server against a throw-away demo database (long lists shortened). Amounts are PKR.\n\n';
  for (const e of JSON.parse(fs.readFileSync(exFile, 'utf8'))) {
    md += `### ${e.title}\n\n**Request** (auth: ${e.request.auth})\n\n\`\`\`http\n${e.request.method} ${e.request.url}\n${e.request.body !== undefined ? 'Content-Type: application/json\n\n' + JSON.stringify(e.request.body, null, 2) + '\n' : ''}\`\`\`\n\n**Response ${e.status}**\n\n\`\`\`json\n${typeof e.response === 'string' ? e.response : JSON.stringify(e.response, null, 2)}\n\`\`\`\n\n`;
  }
}
fs.writeFileSync(path.join(__dirname, '..', 'docs', 'API.md'), md);
console.log(`API.md written: ${registry.length} endpoints.`);
