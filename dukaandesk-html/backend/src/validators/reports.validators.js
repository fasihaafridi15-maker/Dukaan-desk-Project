'use strict';
const { z, dateStr, digits, noQuery } = require('./common');
const { addDays } = require('../utils/dates');
const range = z.object({ from: dateStr.optional(), to: dateStr.optional() }).strict().refine((q) => !(q.from && q.to) || q.from <= q.to, { message: 'from must not be after to', path: ['from'] });
const daily = z.object({ from: dateStr, to: dateStr }).strict().refine((q) => q.from <= q.to, { message: 'from must not be after to', path: ['from'] }).refine((q) => q.to <= addDays(q.from, 91), { message: 'At most 92 days', path: ['to'] });
const monthly = z.object({ year: z.string().regex(/^20\d{2}$/, 'A year like 2026').transform(Number) }).strict();
const best = z.object({ limit: digits(2).refine((n) => n >= 1 && n <= 50, '1 to 50').default(10), from: dateStr.optional(), to: dateStr.optional() }).strict();
module.exports = { summary: { query: range }, daily: { query: daily }, monthly: { query: monthly }, range: { query: range }, best: { query: best }, none: { query: noQuery } };
