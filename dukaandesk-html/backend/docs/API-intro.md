# DukaanDesk API (Phase 2C)

Base URL (development): `http://127.0.0.1:3000`. All paths start with `/api`. All bodies are JSON. This file is generated from the code (`npm run docs:api`), so every route in the server is listed.

**Access in Phase 2C:** the **public** endpoints need no login. The **owner** endpoints (56 routes) need an owner session created by `POST /api/auth/login`; without one every owner endpoint answers `401`. There is no public registration: the owner account is created once, on the server, with `npm run owner:create` (see `OWNER-SETUP.md`).

## Conventions

- **Success:** `{ "data": ..., "meta": { "page", "limit", "total" } }` (`meta` only on lists, `totalAmount` also on expenses).
- **Error:** `{ "error": { "code", "message", "requestId", "details"? } }`. `details` only lists which fields are invalid, never the values sent. `requestId` also arrives in the `X-Request-Id` header and in the server log.
- **Money:** PKR numbers with at most 2 decimals. **Times:** ISO 8601 UTC (`2026-12-11T07:00:00Z`). **Business dates** in filters (`from`, `to`, `date`) are Pakistan dates `YYYY-MM-DD` (UTC+5).
- **Phone numbers** are accepted as `0321-4455667`, `03214455667` or `+92 321 4455667` and stored as `03214455667`.
- **IDs:** products and other records use numeric ids. (Phase 1 used strings such as `cl1`; the SKU is the stable human key, e.g. `CLT-001`.)
- **Paging:** `page` (from 1) and `limit` (1 to 100).
- **Unknown fields** in a request body or query string are rejected with `400 VALIDATION_FAILED` (this blocks mass-assignment).

## Status codes

| Code | Meaning |
|---|---|
| 200 / 201 | OK / created |
| 400 `VALIDATION_FAILED`, `MALFORMED_JSON`, `INVALID_INPUT` | the request is not acceptable; fix it |
| 401 `UNAUTHENTICATED` | owner endpoint without a valid session |
| 401 `INVALID_CREDENTIALS` | login failed. The message is always `Invalid email or password`, whatever the reason |
| 403 `FORBIDDEN` | missing or wrong `X-CSRF-Token`, or cross-site request |
| 400 `HTTPS_REQUIRED` | login attempted over plain http while the server is configured for Secure cookies |
| 400 `INVALID_CURRENT_PASSWORD`, `WEAK_PASSWORD` | password change refused |
| 404 `NOT_FOUND` | no such record (also used for any wrong order token) |
| 409 `DUPLICATE`, `STATUS_NOT_ALLOWED`, `INSUFFICIENT_STOCK`, `PRODUCT_UNAVAILABLE`, `SUPPLIER_UNAVAILABLE`, `ALREADY_VOIDED`, `RULE_VIOLATION`, `RELATED_RECORD` | a business rule refused the change |
| 413 / 415 | body too large (limit 50 kb) / not `application/json` |
| 422 `DATA_REJECTED` | a value was refused by the data rules |
| 429 `RATE_LIMITED` | too many requests |
| 500 `INTERNAL_ERROR` | unexpected; details are in the server log only |

## How a browser talks to the owner API

1. `GET /api/auth/csrf` returns `{ data: { csrfToken } }` and sets the session cookie (`HttpOnly`; JavaScript cannot read it).
2. `POST /api/auth/login` with `{ email, password }`, header `X-CSRF-Token: <token from step 1>` and `Content-Type: application/json`. On success the session id is replaced, the cookie is re-issued and the response carries a **new** `csrfToken`.
3. Every owner request sends the cookie automatically (`fetch(..., { credentials: 'include' })`). Every request other than GET must also send `X-CSRF-Token` and, if it has a body, `Content-Type: application/json`.
4. After a page reload call `GET /api/auth/session`: it confirms the login and returns the token again (and may rotate the session id).
5. `POST /api/auth/logout` ends the session. `POST /api/auth/change-password` ends **all** the owner's sessions; log in again afterwards.

Keep the CSRF token in memory only. Never put it, or anything else from the login response, in `localStorage` or `sessionStorage`; the session itself lives in the HttpOnly cookie. Cookie lifetime: 2 hours idle (extended by activity), 12 hours absolute.

Login protections: after 5 wrong passwords the account is locked for 15 minutes; failed logins are also limited per IP and per email (10 per 15 minutes each). A locked, unknown, wrong-password and deactivated login all look identical (`401 INVALID_CREDENTIALS`).

