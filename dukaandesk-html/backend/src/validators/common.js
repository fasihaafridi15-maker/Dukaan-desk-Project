'use strict';
const { z } = require('zod');
const { isValidDateString } = require('../utils/dates');
const { normalizePhone } = require('../utils/phone');

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const noControl = (s) => !CONTROL.test(s);

// text(min, max): trimmed string, no control characters. Stored as typed; the frontend must escape on display.
const text = (min, max) => z.string().trim().min(min).max(max).refine(noControl, 'Contains invalid characters');
const optText = (max) => z.string().trim().max(max).refine(noControl, 'Contains invalid characters');

const pathId = z.string().regex(/^[1-9]\d{0,17}$/, 'Invalid id').transform(Number);
const bodyId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const digits = (max) => z.string().regex(new RegExp(`^\\d{1,${max}}$`), 'Must be a whole number').transform(Number);
const page = digits(6).refine((n) => n >= 1, 'Must be 1 or more').default(1);
const limit = (def = 20) => digits(3).refine((n) => n >= 1 && n <= 100, 'Must be between 1 and 100').default(def);
const searchText = z.string().trim().min(1).max(100).refine(noControl, 'Contains invalid characters');
const dateStr = z.string().refine(isValidDateString, 'Must be a real date as YYYY-MM-DD');
const boolStr = z.enum(['true', 'false']).transform((v) => v === 'true');

const money = (max = 99999999.99) => z.number().max(max).refine((v) => Number.isFinite(v) && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'At most 2 decimal places');
const price = money().refine((v) => v > 0, 'Must be more than 0');
const cost = money().refine((v) => v >= 0, 'Must be 0 or more');

const phone = z.string().min(7).max(25).transform((v) => normalizePhone(v)).refine((v) => v !== null, 'Must be a Pakistani mobile number like 0321-4455667').transform((v) => v);
const email = z.string().trim().max(254).regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'Invalid email address');

const IMAGE_PATH = /^images\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(?:jpg|jpeg|png|webp|avif|gif)$/;
const imagePath = z.string().max(255).regex(IMAGE_PATH, 'Must be an existing image path like images/products/clothing/cl1.jpg').refine((p) => !p.includes('..'), 'Invalid path');

const orderItems = z.array(z.object({ productId: bodyId, quantity: z.number().int().min(1).max(100000) }).strict()).min(1, 'Add at least one item').max(50, 'At most 50 different items');
const customerBody = z.object({ name: text(3, 100), phone, email: email.optional(), city: text(2, 60), address: text(5, 255) }).strict();

const noQuery = z.object({}).strict();
const idParams = z.object({ id: pathId }).strict();
const dateRangeQuery = { from: dateStr.optional(), to: dateStr.optional() };

module.exports = { z, text, optText, pathId, bodyId, page, limit, searchText, dateStr, boolStr, money, price, cost, phone, email, imagePath, orderItems, customerBody, noQuery, idParams, dateRangeQuery, digits };
