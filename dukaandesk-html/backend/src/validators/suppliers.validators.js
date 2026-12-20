'use strict';
const { z, text, optText, page, limit, searchText, boolStr, email, idParams, noQuery, bodyId, dateStr, cost, pathId } = require('./common');
const sPhone = z.string().trim().regex(/^[0-9+() -]{7,20}$/, 'Phone may contain digits, + ( ) and dashes (7-20 characters)');
const fields = { name: text(3, 150), contactPerson: optText(100), phone: sPhone, email, city: optText(60), address: optText(255), supplies: optText(255) };
const list = { query: z.object({ q: searchText.optional(), active: boolStr.optional(), page, limit: limit(20) }).strict() };
const byId = { params: idParams, query: noQuery };
const create = { query: noQuery, body: z.object({ name: fields.name, phone: fields.phone, contactPerson: fields.contactPerson.optional(), email: fields.email.optional(), city: fields.city.optional(), address: fields.address.optional(), supplies: fields.supplies.optional() }).strict() };
const update = { params: idParams, query: noQuery, body: z.object({ name: fields.name.optional(), phone: fields.phone.optional(), contactPerson: fields.contactPerson.nullable().optional(), email: fields.email.nullable().optional(), city: fields.city.nullable().optional(), address: fields.address.nullable().optional(), supplies: fields.supplies.nullable().optional(), isActive: z.boolean().optional() }).strict().refine((o) => Object.keys(o).length > 0, 'Send at least one field to change') };

const pList = { query: z.object({ supplierId: pathId.optional(), from: dateStr.optional(), to: dateStr.optional(), page, limit: limit(20) }).strict() };
const pCreate = { query: noQuery, body: z.object({ supplierId: bodyId, date: dateStr, items: z.array(z.object({ productId: bodyId, quantity: z.number().int().min(1).max(100000), unitCost: cost }).strict()).min(1).max(50) }).strict() };
module.exports = { list, byId, create, update, pList, pCreate };
