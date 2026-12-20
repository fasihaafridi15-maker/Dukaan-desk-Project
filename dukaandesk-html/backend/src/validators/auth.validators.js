'use strict';
const { z, noQuery } = require('./common');
// Login input is checked for SHAPE only. The password policy is never revealed or applied at login.
const login = { query: noQuery, body: z.object({
  email: z.string().trim().toLowerCase().min(3).max(254),
  password: z.string().min(1).max(1024),
}).strict() };
const changePassword = { query: noQuery, body: z.object({
  currentPassword: z.string().min(1).max(1024),
  newPassword: z.string().min(1).max(1024),
}).strict() };
module.exports = { login, changePassword, noQuery };
