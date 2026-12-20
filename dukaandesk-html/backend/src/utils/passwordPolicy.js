'use strict';
// Server-side password rules for the owner account. Pure functions: no dependencies, fully unit-tested.
// Messages are static text. They never repeat the password.
const MIN_LENGTH = 12;
const MAX_BYTES = 72;                       // bcrypt only uses the first 72 bytes; longer input is refused rather than silently cut
const BANNED = ['password', 'passw0rd', 'qwerty', '123456', 'abc123', 'letmein', 'iloveyou', 'dukaandesk', 'welcome1'];
const CONTROL = /[\u0000-\u001F\u007F]/;

function validatePassword(password, { email, displayName } = {}) {
  const issues = [];
  if (typeof password !== 'string' || password.length === 0) return { ok: false, issues: ['A password is required'] };
  if ([...password].length < MIN_LENGTH) issues.push(`Use at least ${MIN_LENGTH} characters`);
  if (Buffer.byteLength(password, 'utf8') > MAX_BYTES) issues.push(`Use at most ${MAX_BYTES} bytes`);
  if (CONTROL.test(password)) issues.push('Must not contain control characters');
  if (!/\p{L}/u.test(password) || !/[^\p{L}]/u.test(password)) issues.push('Mix letters with numbers or symbols');
  if (new Set([...password]).size < 6) issues.push('Too repetitive');
  const norm = password.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  if (BANNED.some((b) => norm.includes(b))) issues.push('Too easy to guess');
  const lower = password.toLowerCase();
  const local = typeof email === 'string' ? email.toLowerCase().split('@')[0] : '';
  if (local.length >= 4 && lower.includes(local)) issues.push('Must not contain your email name');
  if (typeof displayName === 'string') {
    for (const part of displayName.toLowerCase().split(/\s+/)) if (part.length >= 4 && lower.includes(part)) { issues.push('Must not contain your name'); break; }
  }
  return { ok: issues.length === 0, issues };
}
module.exports = { validatePassword, MIN_LENGTH, MAX_BYTES };
