'use strict';
// bcrypt wrapper. The library is loaded on first use, so code that only builds routes never needs it.
// A password is never logged, stored or returned by anything in this file.
const crypto = require('node:crypto');
const { MAX_BYTES } = require('../utils/passwordPolicy');

function createPasswordService({ cost, lib } = {}) {
  let bc = lib || null;
  const bcrypt = () => (bc ||= require('bcrypt'));
  let dummy = null;
  return {
    cost,
    hash: (password) => bcrypt().hash(password, cost),
    // true only if the password matches AND is within bcrypt's real input limit. Any library error counts as "no match".
    async verify(password, hash) {
      try { const ok = await bcrypt().compare(password, hash); return ok && Buffer.byteLength(password, 'utf8') <= MAX_BYTES; } catch { return false; }
    },
    // A real hash of random data at the configured cost: compared against when the account does not exist (or is locked),
    // so every login attempt costs one bcrypt comparison.
    dummyHash() { return (dummy ||= bcrypt().hash(crypto.randomBytes(24).toString('hex'), cost)); },
  };
}
module.exports = { createPasswordService };
