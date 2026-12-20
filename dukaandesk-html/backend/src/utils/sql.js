'use strict';
// Helpers for building SQL safely. Values always go through placeholders; only validated integers are inlined.
const escapeLike = (s) => String(s).replace(/[\\%_]/g, (c) => '\\' + c);
const likeContains = (s) => `%${escapeLike(s)}%`;
function pageClause(page, limit) {
  const p = Number(page), l = Number(limit);
  if (!Number.isInteger(p) || !Number.isInteger(l) || p < 1 || l < 1 || l > 100) throw new Error('internal: invalid paging values');
  return ` LIMIT ${l} OFFSET ${(p - 1) * l}`;
}
const num = (v) => (v === null || v === undefined ? null : Number(v));
module.exports = { escapeLike, likeContains, pageClause, num };
