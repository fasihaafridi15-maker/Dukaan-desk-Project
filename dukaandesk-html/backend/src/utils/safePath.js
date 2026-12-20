'use strict';
// URL paths go into logs. The order-confirmation URL contains the buyer's secret token, so tokens are masked.
// Rules: any long hex segment, and the segment after /api/public/orders/, becomes ":token".
function safePath(p) {
  const path = String(p || '').split('?')[0].slice(0, 200);
  const parts = path.split('/');
  return parts.map((seg, i) => (/^[0-9a-fA-F]{20,}$/.test(seg) || (parts[1] === 'api' && parts[2] === 'public' && parts[3] === 'orders' && i === 4 && seg) ? ':token' : seg)).join('/');
}
module.exports = { safePath };
