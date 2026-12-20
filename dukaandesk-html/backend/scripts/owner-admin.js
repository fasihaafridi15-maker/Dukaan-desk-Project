#!/usr/bin/env node
'use strict';
// Owner account administration (database ADMIN account from .env; run on the server, never exposed over HTTP).
//   npm run owner:create                       first-time setup (asks for email, name, password)
//   node scripts/owner-admin.js reset-password --email owner@shop.pk
//   node scripts/owner-admin.js unlock|deactivate|activate --email owner@shop.pk
// The password is typed at a hidden prompt. For automation only, DD_OWNER_PASSWORD may supply it (never put it in a file or shell history).
const readline = require('node:readline');
const { loadDotenv, loadAdminDbConfig, loadConfig, ConfigError } = require('../src/config');
const { ownerAdmin, OwnerAdminError } = require('../src/services/owner-admin');
const { createPasswordService } = require('../src/services/passwords');

function ask(q) {
  return new Promise((resolve) => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(q, (a) => { rl.close(); resolve(a); }); });
}
function askHidden(q) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) return reject(new OwnerAdminError('No terminal available for a hidden password prompt. Run this in a terminal (or set DD_OWNER_PASSWORD for automation).'));
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = () => {};   // print nothing while the password is typed
    process.stdout.write(q);
    rl.question('', (a) => { rl.close(); process.stdout.write('\n'); resolve(a); });
  });
}
async function newPassword() {
  if (process.env.DD_OWNER_PASSWORD) return process.env.DD_OWNER_PASSWORD;
  const a = await askHidden('Type the new password (hidden) > '); const b = await askHidden('Type it again (hidden) > ');
  if (a !== b) throw new OwnerAdminError('The two passwords do not match');
  return a;
}
const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : undefined; };

async function main() {
  const cmd = process.argv[2];
  if (!['create', 'reset-password', 'unlock', 'deactivate', 'activate'].includes(cmd)) throw new OwnerAdminError('Usage: owner-admin.js <create|reset-password|unlock|deactivate|activate> [--email ...] [--name ...]');
  loadDotenv();
  const cost = Number(process.env.BCRYPT_COST || 12);
  if (!Number.isInteger(cost) || cost < 12 || cost > 15) throw new ConfigError('BCRYPT_COST must be 12 to 15 for owner passwords');
  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection({ ...loadAdminDbConfig(), dateStrings: true, multipleStatements: false });
  try {
    await conn.query("SET time_zone='+00:00'");
    const admin = ownerAdmin({ conn, passwords: createPasswordService({ cost }) });
    const email = arg('email') || (await ask('Owner email: '));
    if (cmd === 'create') {
      const displayName = arg('name') || (await ask('Display name: '));
      const r = await admin.create({ email, displayName, password: await newPassword() });
      console.log(`Owner account created (id ${r.id}). You can now log in at POST /api/auth/login.`);
    } else if (cmd === 'reset-password') { await admin.resetPassword({ email, password: await newPassword() }); console.log('Password reset. All sessions ended and any lockout cleared.'); }
    else { await admin[cmd]({ email }); console.log(`Done: ${cmd}.`); }
  } finally { await conn.end(); }
}
main().catch((e) => {
  if (e instanceof OwnerAdminError || e instanceof ConfigError) { console.error(e.message); process.exit(1); }
  console.error('Failed:', e && e.code ? e.code : e && e.message); process.exit(1);   // never print SQL or passwords
});
