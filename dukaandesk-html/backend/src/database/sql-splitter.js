'use strict';
// Splits a .sql file into single statements the way the mysql command-line client does,
// including "DELIMITER $$" blocks (triggers and procedures). Strings, backtick names and comments are respected.
function splitSql(sql) {
  const out = [];
  let delim = ';';
  let buf = '';
  let i = 0;
  const n = sql.length;
  const flush = () => {
    const stmt = buf.trim();
    buf = '';
    if (!stmt) return;
    // skip chunks that contain only comments
    const stripped = stmt.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\n)\s*(--[ \t].*|--$|#.*)/g, '').trim();
    if (stripped) out.push(stmt);
  };
  while (i < n) {
    const atLineStart = i === 0 || sql[i - 1] === '\n';
    if (atLineStart && /^delimiter[ \t]/i.test(sql.slice(i, i + 10))) {
      let end = sql.indexOf('\n', i); if (end === -1) end = n;
      const newDelim = sql.slice(i + 9, end).trim();
      if (!newDelim) throw new Error('DELIMITER without a value');
      flush();
      delim = newDelim; i = end + 1; continue;
    }
    const ch = sql[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      let j = i + 1;
      while (j < n) {
        if (sql[j] === '\\' && ch !== '`') { j += 2; continue; }
        if (sql[j] === ch) { if (sql[j + 1] === ch) { j += 2; continue; } break; }
        j++;
      }
      if (j >= n) throw new Error('Unterminated quoted text in SQL file');
      buf += sql.slice(i, j + 1); i = j + 1; continue;
    }
    if ((ch === '-' && sql[i + 1] === '-' && (i + 2 >= n || /[ \t\r\n]/.test(sql[i + 2]))) || ch === '#') {
      let end = sql.indexOf('\n', i); if (end === -1) end = n;
      buf += sql.slice(i, end); i = end; continue;
    }
    if (ch === '/' && sql[i + 1] === '*') {
      const end = sql.indexOf('*/', i + 2);
      if (end === -1) throw new Error('Unterminated comment in SQL file');
      buf += sql.slice(i, end + 2); i = end + 2; continue;
    }
    if (sql.startsWith(delim, i)) { flush(); i += delim.length; continue; }
    buf += ch; i++;
  }
  flush();
  return out;
}
module.exports = { splitSql };
