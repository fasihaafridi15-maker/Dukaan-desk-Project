'use strict';
// Pakistani mobile numbers: stored as 03XXXXXXXXX. Accepts spaces, dashes, +92 and 92 prefixes (same rule as Phase 1).
function normalizePhone(input) {
  const digits = String(input ?? '').replace(/\D/g, '').replace(/^92/, '0');
  return /^03\d{9}$/.test(digits) ? digits : null;
}
const maskPhone = (p) => (p && p.length === 11 ? `${p.slice(0, 4)}****${p.slice(8)}` : null);
module.exports = { normalizePhone, maskPhone };
