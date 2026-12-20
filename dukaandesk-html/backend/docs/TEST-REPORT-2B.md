# Phase 2B test report

Everything here was **executed**. Environment: Linux (Ubuntu 24.04), Node.js 22, MySQL Community 8.0.46 (strict mode, binary logging on), tests run as the MySQL root account over a local socket. The final run was made from a **fresh extraction of the delivered ZIP** (`npm ci`, then the commands below).

## Result
| Suite | Tests | Passed | Failed |
|---|---|---|---|
| Backend (`npm test`, 11 files) | 207 | **207** | **0** |
| Phase 2A database tests (`database/tests/run-tests.sh`, re-run as a regression check) | 279 | **279** | **0** (6 listed as not tested, unchanged from Phase 2A) |
| Phase 2A catalogue check (`database/tests/catalog-compat.sh`) | 11 | **11** | **0** |
| Secret scan (`scripts/scan-secrets.js`) | n/a | 0 new findings (1 known Phase 1 website item) | |
| `npm audit` | n/a | 0 vulnerabilities | |
| ZIP content check (`scripts/package-check.js`) | n/a | OK: no `.env`, `node_modules`, logs, keys or dumps | |

Per file: `unit` 40 · `migrate` 9 · `startup` 7 · `seed` 11 · `public` 27 · `owner-auth` 19 · `owner-catalog` 19 · `owner-orders-sales` 19 · `owner-business` 22 · `reports` 16 · `security` 18.

**Isolation.** Every backend test file creates its own database `dukaandesk_test_<8 random hex>` (plain `CREATE DATABASE`, fails if it exists) and two temporary MySQL accounts `ddt_pub_*` / `ddt_own_*`, and drops exactly those at the end. The helper refuses any other name. No test connects to a database named `dukaandesk`. (The Phase 2A suite also fingerprints the real database before and after; it passed.)

## What was tested (your list)
| Area | Tests | Result |
|---|---|---|
| Server startup | real server process: boots, `/api/health`, owner closed, clean shutdown; refuses root account, weak production config, missing settings, wrong DB password, pending/changed migrations; no secrets in output | PASSED |
| Database connectivity | start-up check, every suite | PASSED |
| Migration runner | fresh install, repeat = no-op, `--status`, upgrade 000-007 -> 010 (fixes the sequence bug), edited-file refusal, out-of-order and missing-file refusal, missing database not created, two runners at once, **same schema as the shell runner** | PASSED |
| Seed scripts | 62 products exact (name, SKU, price, cost, category, status, reorder level, image paths, files exist), Phase 1 stock reproduced for every product, orders/sales/purchases/expenses, integrity checks clean, no owner/session/audit rows, all-or-nothing, refuses production / no `--yes` / second run | PASSED |
| Public product APIs | list, paging, sort, search, category filter, detail, shop, categories, draft/archived hidden, units-left rule | PASSED |
| Product management | list/search/filter, create, validation, duplicate SKU, price change (old orders unchanged), archive, images (existing files only; traversal/URLs refused), no delete route | PASSED |
| Inventory operations | levels, low stock, adjust/set with reason, never below zero, ledger entries, reorder level, stock not editable via product update | PASSED |
| Order creation | public + owner; server-side prices/fee/totals; Phase 1 order numbers continue without gaps; merged lines; snapshots; returning customer; 8 simultaneous orders for 3 units -> exactly 3 succeed | PASSED |
| Order cancellation + stock restoration | restores once; repeat cancel refused; from processing; **6 simultaneous cancels -> 1 succeeds**; cancel racing a status change; final states are final | PASSED |
| Sales and voiding | all 4 payment methods; server total; future/invalid dates; void restores once; repeat refused; **6 simultaneous voids -> 1 succeeds**; sale stays readable | PASSED |
| Expenses, customers, suppliers, purchases | CRUD rules, validation, filters; purchase-linked expenses cannot be edited/deleted; purchase adds stock + one linked expense; inactive supplier / archived product / duplicate lines refused | PASSED |
| Reporting calculations | hand-computed scenario (pending, cancelled, voided, stock purchase, delivery fees; summary, daily, monthly, orders, walk-in, expenses, inventory, best sellers) **and** the seeded shop recomputed independently from the Phase 1 data | PASSED |
| Input validation | every write endpoint rejects unknown fields (mass assignment), wrong types, ranges, dates, control characters; errors never echo submitted values | PASSED |
| SQL injection resistance | hostile text in every list filter, customer fields, supplier fields, tokens, ids, sorts, LIKE wildcards: never a 500, never widened results, tables intact | PASSED |
| Public/private data separation | field-by-field scans of every public response; no customer/supplier/owner/cost data; masked phone; token-only confirmation; plus the Phase 2A MySQL-account tests | PASSED |

## Security checks you listed
| Check | Result |
|---|---|
| Unauthenticated users cannot access owner APIs | PASSED: **all 56 owner routes** answer 401 without a session (enumerated from the route registry), unknown owner paths too, no cookie issued |
| Forged / tampered / expired / too-old / deactivated-owner sessions | PASSED (all refused; stale ones destroyed) |
| CSRF, cross-site origin, JSON-only writes | PASSED |
| Public users cannot reach private business data | PASSED |
| Customers cannot modify or cancel orders | PASSED: no public route can; wrong/guessed tokens return the same 404 |
| Invalid or manipulated IDs and tokens rejected | PASSED |
| Mass assignment / unauthorized field changes prevented | PASSED |
| Sensitive fields never in public responses | PASSED |
| Error responses reveal no internals; forced database failure -> generic 500 | PASSED |
| Logs contain no customer data, tokens, cookies, secrets, SQL | PASSED |
| Rate limits (checkout, token lookups, general, owner area) | PASSED |
| Security headers, CORS allow-list, body limits | PASSED |
| Secrets scan, `.env` / ZIP exclusion, admin credentials unused by server | PASSED |
| Session cookie flags (HttpOnly, SameSite, Secure behind HTTPS proxy, signed id) | PASSED, exercised by creating a real session through the production middleware in a throw-away app |

## Problems the tests found, and what was done
1. **`PUT /products/:id/images` could never have worked**: my HTTP-method allow-list omitted PUT. Found by the "every owner route" test. Fixed.
2. **A foreign-key violation answered 500** (MySQL error 1216 instead of 1452). Mapped; unit-tested.
3. **Order tokens matched case-insensitively** (MySQL text comparison), so an UPPERCASE token worked. Exact lowercase is now enforced in code.
4. **The buyer's secret token was written to the request log** through the URL path. Paths are now masked in the request and error logs.
5. **My own SECURITY.md quoted the Phase 1 demo password**; the secret scan caught it. Removed.
6. **`npm audit` found high-severity issues** in a copy of `mysql2` nested inside the session store. Fixed with an npm `overrides` entry; now 0 vulnerabilities.
7. Test-code mistakes of mine (not application faults), fixed: URL normalisation of `..` by the HTTP client, a cookie-flag fixture that stored flags in the session, wrong stock arithmetic, a `%` search expectation (two real products contain "100%"), and a hanging test server. No test was loosened to hide a failure.

## NOT TESTED (and why)
**Needs Phase 2C (owner login does not exist yet):** owner setup script; login success/failure; bcrypt hashing and timing behaviour; login rate limiting and account lockout through the API; session regeneration / fixation at login; logout and session invalidation; password-change invalidation; CSRF token delivery to the browser; production-mode cookies end to end over real HTTPS; audit rows for login events. (The guard these will plug into is tested.)
**Needs Phase 2D (frontend integration):** a real browser calling the API (CORS in practice); escaping of stored text on the pages (XSS); mapping Phase 1 string ids (`cl1`) to numeric ids; cart/checkout screens; removal of the Phase 1 demo login and `register.html`; DeskAI.
**Environment limits:** Windows and Git Bash; Node versions other than 22 (package says 20+); MySQL other than 8.0.46; replicas; MySQL over TCP/TLS or with a password-protected root (tests ran over a local socket); servers or sessions not in UTC; non-strict SQL mode; several server processes sharing rate limits; load and performance; behaviour under a real reverse proxy beyond the forwarded-header cookie check.
**What the tests do not prove:** the absence of bugs or vulnerabilities, or the security of anything not yet written (Phase 2C). This is not a penetration test.

## Re-running
`cd backend && TEST_DB_ADMIN_USER=root TEST_DB_ADMIN_PASSWORD=... npm test` (see `README.md`). Raw TAP output of the final run is in `docs/last-test-run.txt`.
