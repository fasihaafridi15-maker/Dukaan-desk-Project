#!/usr/bin/env node
'use strict';
// Looks for credentials that should never be in source code, the website, or a ZIP.
//   node scripts/scan-secrets.js            scan backend + database + the website, print findings
// Exit code 1 if there are findings other than the ones listed in KNOWN (Phase 1 prototype items tracked for Phase 2D).
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const SKIP_DIRS = new Set(['node_modules', '.git', 'images', 'coverage']);
const TEXT_EXT = new Set(['.js', '.json', '.html', '.css', '.sql', '.sh', '.md', '.txt', '.env', '.example', '.yml', '.yaml', '.cjs', '.mjs']);
const PLACEHOLDER = /(placeholder|change-?me|replace-?with|example|your[-_ ]|xxxx|<[^>]+>|process\.env|\$\{|\.\.\.|test-|dummy|fake)/i;
const RULES = [
  { id: 'private-key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { id: 'credentialed-url', re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@'"]+:[^\s@'"]{3,}@[^\s'"]+/i },
  { id: 'aws-key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: 'api-key-token', re: /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{20,}\b/ },
  { id: 'secret-assignment', re: /\b(?:[A-Za-z_]*(?:pass(?:word|wd)?|secret|api[_-]?key|private[_-]?key|auth[_-]?token))\s*[:=]\s*(['"])([^'"\n]{6,})\1/i },
];
// Phase 1 frontend items. They stay until Phase 2D replaces the prototype login; the scan fails on anything NEW.
const KNOWN = [{ file: 'js/common.js', rule: 'secret-assignment', note: 'Phase 1 prototype demo login (DEMO.password) in public JavaScript: remove in Phase 2D' }];

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(full); else yield full;
  }
}
function scan(root = ROOT) {
  const findings = [];
  for (const file of walk(root)) {
    const rel = path.relative(root, file).split(path.sep).join('/');
    if (rel.startsWith('backend/tests/') || rel === 'backend/scripts/scan-secrets.js') continue;   // tests use throw-away generated values; scanner holds the patterns
    if (rel.endsWith('.zip') || /(^|\/)package-lock\.json$/.test(rel)) continue;
    const base = path.basename(file); const ext = path.extname(file) || (base.startsWith('.env') ? '.env' : '');
    if (base === '.env' || (base.startsWith('.env.') && base !== '.env.example')) { findings.push({ file: rel, line: 0, rule: 'env-file-present' }); continue; }
    if (!TEXT_EXT.has(ext) && !base.startsWith('.env')) continue;
    if (fs.statSync(file).size > 2_000_000) continue;
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((text, i) => {
      for (const r of RULES) { const m = r.re.exec(text); if (m && !PLACEHOLDER.test(text)) findings.push({ file: rel, line: i + 1, rule: r.id }); }
    });
  }
  return findings;
}
const isKnown = (f) => KNOWN.some((k) => k.file === f.file && k.rule === f.rule);
if (require.main === module) {
  const all = scan(); const fresh = all.filter((f) => !isKnown(f));
  for (const f of all) console.log(`${isKnown(f) ? 'known  ' : 'FINDING'} ${f.file}:${f.line}  [${f.rule}]${isKnown(f) ? '  ' + KNOWN.find((k) => k.file === f.file && k.rule === f.rule).note : ''}`);
  console.log(`${all.length} match(es), ${fresh.length} new.`); process.exit(fresh.length ? 1 : 0);
}
module.exports = { scan, isKnown, KNOWN, RULES };
