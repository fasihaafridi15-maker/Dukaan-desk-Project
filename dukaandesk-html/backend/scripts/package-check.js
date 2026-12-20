#!/usr/bin/env node
'use strict';
// Verifies a ZIP or folder is safe to hand over: no secrets, dumps, logs, keys, node_modules, or real .env files.
//   node scripts/package-check.js <folder>
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const BAD = [/(^|\/)\.env$/, /(^|\/)\.env\.(?!example$)/, /(^|\/)node_modules(\/|$)/, /\.log$/, /\.pem$/, /\.key$/, /\.(dump|sql\.gz|bak)$/, /(^|\/)backups(\/|$)/, /(^|\/)\.git(\/|$)/, /dukaandesk-[\w-]*\.sql$/];
const bad = []; let n = 0;
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); const rel = path.relative(root, f).split(path.sep).join('/'); if (BAD.some((r) => r.test(rel))) { bad.push(rel); continue; } if (e.isDirectory()) walk(f); else n++; } })(root);
console.log(`${n} files checked in ${root}`); if (bad.length) { console.log('NOT SAFE TO SHIP:\n  ' + bad.join('\n  ')); process.exit(1); } console.log('OK: no .env, node_modules, logs, keys, dumps or backups.');
