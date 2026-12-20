'use strict';
// Times are stored in UTC. Business days are Pakistan time (UTC+5, no daylight saving at present).
const PK_OFFSET_HOURS = 5;
const pad = (n) => String(n).padStart(2, '0');

function isValidDateString(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
const utcSql = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;

// Pakistan-date range [from, to] inclusive -> UTC DATETIME bounds [start, endExclusive).
function pkRangeToUtc(from, to) {
  const start = new Date(from + 'T00:00:00Z'); start.setUTCHours(start.getUTCHours() - PK_OFFSET_HOURS);
  const end = new Date(to + 'T00:00:00Z'); end.setUTCDate(end.getUTCDate() + 1); end.setUTCHours(end.getUTCHours() - PK_OFFSET_HOURS);
  return { start: utcSql(start), end: utcSql(end) };
}
function pkToday(now = new Date()) { const d = new Date(now.getTime() + PK_OFFSET_HOURS * 3600_000); return d.toISOString().slice(0, 10); }
function addDays(dateStr, n) { const d = new Date(dateStr + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

// "2026-12-07 10:15:00" (UTC, as MySQL returns with dateStrings) -> ISO 8601 with Z
function toIso(v) { if (v == null) return null; const s = String(v); return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s) ? s.replace(' ', 'T').slice(0, 19) + 'Z' : s; }

module.exports = { PK_OFFSET_HOURS, isValidDateString, pkRangeToUtc, pkToday, addDays, toIso, utcSql };
