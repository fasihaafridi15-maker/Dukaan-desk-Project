# Security design: what exists now and what Phase 2B must add

Legend: **DONE (database, tested)** means it exists in the SQL in this package and a test in `tests/run-tests.sh` exercises it. **PLANNED (2B/2C)** means it is a requirement for backend code that does not exist yet. Nothing marked PLANNED is implemented or tested.

## 1. Public data vs owner-only data
| Data | Public storefront | Owner only |
|---|---|---|
| Active products: id, SKU, name, category, description, price, main image, in-stock flag, units left (only when low) | yes, via `v_public_products` | |
| Product **cost**, exact stock, draft/archived products, stock history | never | yes |
| Categories (active), product images, shop name/phone/email/address/hours/delivery rule | yes, via public views | edit |
| Owner name, settings editing | never | yes |
| A buyer's **own** order (name, address, phone as they typed, items, totals) | only with that order's 128-bit secret token | yes (all) |
| Other customers, all orders, sales, purchases, suppliers, expenses, reports | never | yes |
| Users, password hashes, sessions, audit log | never | owner login code only; audit insert-only |

## 2. How confidentiality is enforced
- **DONE:** the public MySQL account has no table access at all. It can only `SELECT` four views and `EXECUTE` `sp_place_order` and `sp_get_order_by_token`. Tests confirm it is refused on products (so no cost), customers, orders, users, sessions, audit logs, the stock ledger, every write, and every owner procedure. Even a bug or SQL-injection hole in a public route cannot reach owner data.
- **DONE:** confirmation uses `public_token`, 16 random bytes from MySQL's `RANDOM_BYTES` (hex, 32 chars, unique, format-checked). Order numbers (DD-1043), numeric ids and an injection string return nothing in tests.
- **DONE:** the public views contain no cost, hash or token column (checked by a test).
- **PLANNED:** the confirmation URL becomes a secret (`#/confirmation/<token>`): send `Referrer-Policy: no-referrer`, do not log full URLs. Tokens do not expire (limitation).
- **PLANNED:** owner API responses never include `password_hash`; never `SELECT *` from `users`; log redaction for phone/address.

## 3. How authorization will be enforced (Phase 2B)
- Single shop, single owner: every owner route requires a valid owner session, checked **in the server on every request** by middleware attached to each protected router (not by hiding buttons, not by frontend route guards, not by client flags). The check re-reads the user (`is_active = 1`, role `owner`).
- Public routes get only the public connection pool; owner routes only the owner pool. A coding mistake therefore fails at MySQL, not just in JavaScript.
- Object-level (IDOR): there is one owner, so "own data" means "owner data". Public order access is **only** by token, never by id or order number. Owner routes never trust a client-supplied price, total, stock number, status transition or user id (the session supplies the user id).
- **DONE (database layer):** the owner account cannot delete orders/sales/ledger/audit rows, cannot change stock numbers or order status by direct UPDATE (only through procedures), cannot edit the audit log, cannot create owners, cannot change the schema. All tested.

## 4. Authentication and sessions
| Requirement | Status |
|---|---|
| Only bcrypt hashes can be stored (format + cost >= 10 enforced by a CHECK) | **DONE, tested** (plaintext and cost-4 rejected) |
| Exactly one active owner (unique generated column) | **DONE, tested** |
| No public owner registration: no SQL path or account for it; owner created by `sp_create_owner` run by an admin from a setup script | **DONE** (procedure + grants tested: public and owner accounts cannot call it). The setup script itself is **PLANNED (2C)** |
| Lockout counters, atomic: `sp_login_failed` locks after N failures for M minutes, `sp_login_succeeded` resets | **DONE, tested** |
| Session table for `express-mysql-session` (`sessions`) | **DONE** (table exists; not exercised by any app yet) |
| bcrypt cost 12, constant-time handling of unknown emails (compare against a dummy hash), generic "Invalid email or password" | **PLANNED** |
| `express-rate-limit` per IP and per email on login; checking `locked_until` before comparing | **PLANNED** |
| `session.regenerate()` on login, `session.destroy()` + clear cookie on logout, idle timeout (about 2 h) and absolute timeout (about 12 h), invalidate sessions after a password change | **PLANNED** |
| Cookie: `HttpOnly`, `Secure` in production, `SameSite=Strict` (or Lax), custom cookie name; nothing sensitive in localStorage | **PLANNED** |
| CSRF protection for every state-changing owner request (token tied to the session, sent in a header) | **PLANNED** |
| Server-side validation (types, ranges, lengths, IDs, dates, status values) before the database; the database checks are a second layer | **PLANNED** (DB-level validation **DONE**) |
| Parameterized queries only; item lists passed as one bound JSON parameter | **PLANNED** requirement; SQL-injection strings passed through the procedures as data in tests (**DONE**) |
| Helmet security headers, careful CSP, request size limits, centralized error handler that never leaks stack traces or MySQL text | **PLANNED** |
| Audit log writes for login, logout, stock, status, sales, purchases, expenses, suppliers, settings (no passwords, tokens, session ids) | **PLANNED** (table, insert-only permission and append-only triggers **DONE**) |

Known trade-off: lockout protects the owner's password but lets an attacker keep the owner locked out (denial of service). IP rate limiting in the app reduces that; it cannot be removed entirely.

## 5. Integrity (what the database refuses)
Tested: negative stock; prices <= 0; wrong totals; duplicate SKUs/order numbers/customer phones; editing or deleting orders, order items, sales, purchases, history, ledger and audit rows; changing an order's totals or customer details after placing; illegal status moves (including cancelling a completed order and re-opening a cancelled one); a second stock restore for one order or sale (procedure, unique key and parallel requests); stock changes with no ledger row; editing or deleting a purchase's linked expense.

## 6. What this does NOT protect against
A MySQL admin/root account bypasses every rule here (keep it off the app and the network). Anyone who gets the owner's password or session. Malicious code inside the app server. A stolen backup file (encrypt and protect it). Weak MySQL server configuration (exposed port, no TLS) is outside this package.
