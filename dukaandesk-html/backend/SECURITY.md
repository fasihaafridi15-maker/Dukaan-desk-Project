# DukaanDesk security (Phase 2C)

Read this together with `../database/docs/SECURITY-DESIGN.md` (the database side).

**How to read the status labels (please read this first).**
- **VERIFIED (run)**: executed in the delivery environment; raw output in `docs/last-test-run-2c-unit.txt`. Only logic that needs no database and no npm packages could be run there (63 tests, all passed).
- **WRITTEN, NOT YET RUN**: implemented, and an automated test exists in `tests/auth-*.test.js`, but those tests need MySQL, `npm install` and a browser-like HTTP client, none of which the delivery environment had. **Nothing in this group is claimed to work until you run `npm test` and it passes.** Section 10 lists them one by one.
- **IMPLEMENTED + TESTED (2B)**: verified by the Phase 2B report (`docs/TEST-REPORT-2B.md`), code unchanged in 2C except where section 10 says so.

**This document therefore does not claim that owner authentication is complete or secure.** It describes what was built and what has and has not been demonstrated.

## 1. The one-paragraph picture
Customers can only reach a small public API that reads customer-safe views and places orders through database procedures. Every owner endpoint sits behind one guard that needs a server-side owner session (created only by `POST /api/auth/login`), a CSRF token and an allowed origin; without a session every owner endpoint answers 401. The owner account is created once on the server by an administrator (`npm run owner:create`); no HTTP route can create or re-enable an account. The database enforces money and stock rules itself, and the application connects with two limited MySQL accounts (never root).

## 2. What is public and what is not
| Data | Public API | Owner API |
|---|---|---|
| Active products (name, SKU, price, image, in stock, units left only when low) | yes | yes |
| Categories (active), shop name/phone/email/address/hours, delivery rule | yes | yes (+ edit) |
| Product **cost**, exact stock, draft/archived products, stock history | **never** | yes |
| A buyer's own order (name, address, **masked** phone, items, totals) | only with that order's 128-bit secret token | yes (all orders) |
| Customers (names, phones, addresses), all orders, sales, purchases, suppliers, expenses, reports, settings (incl. owner name) | **never** | yes |
| Users, password hashes, sessions, audit log | **never** | audit log read-only; others never returned |

Notes: the shop's contact **email** and phone are public on purpose (the storefront shows them). Use a shop address, not a personal one. The buyer's own confirmation shows their name and address as they typed them, so keep the confirmation URL private (it contains the token).

## 3. Secrets and environment
- All secrets come from environment variables (`.env`, never committed). `.env.example` holds placeholders only. `.gitignore` excludes `.env`, `.env.*`, keys, dumps, logs, `node_modules`, `backups/`. **IMPLEMENTED + TESTED** (`security.test.js`: gitignore entries, placeholder check).
- Start-up refuses: missing/short `SESSION_SECRET`, root MySQL account, one account for both roles, wildcard or malformed CORS origins; and in production also insecure cookies, placeholder secrets/passwords, http origins. Error messages name the variable, never its value. **IMPLEMENTED + TESTED** (`unit.test.js`, `startup.test.js`).
- Three database accounts, three purposes: **public** and **owner** (used by the running server); **admin** (`DB_ADMIN_*`, only read by `npm run migrate` / `seed:demo`; the server code never reads it, which a test checks).
- `node scripts/scan-secrets.js` scans backend, database and website files for private keys, credentialed URLs and hard-coded passwords/secrets. **IMPLEMENTED + TESTED.** Result: no findings in backend or database (see 9 for the one website item).
- API responses never contain stack traces, SQL, table names, paths or configuration; logs never contain bodies, cookies, tokens (paths are masked), customer details or passwords. **IMPLEMENTED + TESTED** (`security.test.js`, `public.test.js`).

## 4. Authentication and authorization (Phase 2C)

### 4.1 Owner account setup (WRITTEN, NOT YET RUN)
- `npm run owner:create` (`scripts/owner-admin.js`, `src/services/owner-admin.js`) uses the database **admin** account from `.env` on the server; the web server never reads those credentials and no HTTP route can create an account.
- Password typed at a hidden prompt (or `DD_OWNER_PASSWORD` for automation), checked by the server-side policy (`src/utils/passwordPolicy.js`: 12+ characters, at most 72 bytes because bcrypt ignores the rest, letters plus numbers/symbols, not repetitive, not a common password, must not contain the email name or display name), hashed with **bcrypt, cost 12** (the script refuses lower; the database `CHECK` refuses a non-bcrypt value or cost below 10) and stored through `sp_create_owner`. The plaintext is never stored, logged or returned.
- Duplicate setup: refused if **any** user row exists; the database independently allows only one active owner.
- No default or hard-coded credentials exist in code, migrations, seeds or `.env.example` (static test, VERIFIED (run)).
- Recovery without e-mail: `owner-admin.js reset-password | unlock | deactivate | activate` (admin only; each writes an audit row; reset and deactivate also end every session).

### 4.2 Login and logout (WRITTEN, NOT YET RUN; decision logic VERIFIED (run) with a scripted database)
- `GET /api/auth/csrf` -> `POST /api/auth/login` (CSRF token + allowed origin + JSON). One bcrypt comparison is always performed (a dummy hash when the account is unknown, locked or inactive), and every failure answers the same `401 INVALID_CREDENTIALS "Invalid email or password"`, so neither the message nor (to first order) the timing reveals whether an account exists.
- **Lockout**: `sp_login_failed` (existing database procedure) after 5 wrong passwords locks for 15 minutes (`LOGIN_MAX_ATTEMPTS`, `LOGIN_LOCK_MINUTES`). While locked, even the correct password is refused and attempts do not extend the lock. After a lock expires the counter is still at its maximum, so **one** further wrong password locks again; a correct password resets it.
- **Rate limits**: failed logins per IP and per (hashed) email, 10 per 15 minutes each, in memory (per process).
- **Session fixation**: `session.regenerate()` on success; the pre-login session id is destroyed and cannot be reused. Session ids are 256-bit random, signed with `SESSION_SECRET`, and a cookie value chosen by a client is never adopted.
- **Logout**: destroys the server-side session row and clears the cookie; needs the CSRF token.
- **HTTPS guard**: with `COOKIE_SECURE=true`, login over a non-HTTPS request is refused (`HTTPS_REQUIRED`) rather than creating a session without its cookie.

### 4.3 Sessions (WRITTEN, NOT YET RUN)
- Server-side, in the MySQL `sessions` table. The cookie holds only the signed random id. The stored data is: owner id, login time, last rotation time, CSRF token, `password_changed_at` as read at login. No password, hash or email.
- Cookie: `HttpOnly` always; `Secure` and `SameSite` from configuration; `Path=/`; no `Domain`; finite lifetime. In production use the name `__Host-dd.sid` (browsers then insist on Secure, Path=/ and no Domain).
- Expiry: **2 h idle** (rolling, `SESSION_IDLE_MINUTES`), **12 h absolute** (fixed in `guard.js`; rotation never extends it).
- **Rotation**: a new id and CSRF token at login, and from `GET /api/auth/session` once the session is older than `SESSION_ROTATE_MINUTES` (30). Rotation is deliberately tied to that one endpoint (the frontend calls it on page load) instead of any request, because rotating inside parallel requests would randomly log the owner out.
- **Deactivated owner**: the guard re-reads the user on **every** request (exists, active, role owner) and destroys the session if not; the admin `deactivate` command also deletes the sessions.
- **Password change** (`POST /api/auth/change-password`, needs the current password): updates the hash and `password_changed_at`, deletes **all** the owner's sessions (including the current one: log in again), and the guard rejects any older session that survives, because the login-time `password_changed_at` no longer matches.
- Never exposed to JavaScript: the session id exists only in the HttpOnly cookie and never in a response body or log; the CSRF token is returned in JSON for the page to keep **in memory**. Nothing in the server code or API docs uses or recommends `localStorage` / `sessionStorage` (static test VERIFIED (run)).

### 4.4 CSRF and request security (WRITTEN, NOT YET RUN; middleware logic VERIFIED (run))
- Per-session 256-bit token in `X-CSRF-Token`, timing-safe comparison, fails closed when the session has none; required on **every** non-GET request to `/api/owner/*` and on login, logout and password change.
- `Origin` must be the allow-list or the API's own origin; if a browser sends no `Origin`, a cross-site/same-site `Sec-Fetch-Site` is refused.
- Request bodies must be `application/json` (415 otherwise) on the owner and auth areas.
- CORS: exact-origin allow-list, credentials only for listed origins, no wildcard (Phase 2B tests, unchanged). Helmet, 50 kb body limit and all request validation are unchanged.

### 4.5 Authorization of all owner routes (WRITTEN, NOT YET RUN; wiring VERIFIED (run) statically)
- 56 owner routes (counted from the route files, VERIFIED (run); counted from the live registry by an integration test, not yet run). They are all mounted under one router behind session -> rate limit -> owner guard -> CSRF -> JSON check, so a route added there cannot be reached without them. Unknown owner and auth paths answer 401 (deny by default).
- Auth routes use two access classes in the registry (`auth` = before login, `session` = needs an owner session) so the 56-route count and the exact public-route list pinned by Phase 2B tests are unchanged.
- Customers have no session at all: public routes never create or read one.

### 4.6 Audit logging (WRITTEN, NOT YET RUN)
`auth.login`, `auth.login_failed` (reason code only: `unknown_account`, `bad_password`, `locked`, `inactive`), `auth.logout`, `auth.password_change`, `auth.password_change_failed`, plus `owner.setup` and the admin commands. Rows hold user id, IP and user agent. They never hold passwords, hashes, cookies, session ids, CSRF tokens or the attempted email. Request logs never contain bodies, cookies or query strings (Phase 2B). A failed audit write is logged and does not undo the action.

## 5. Public API safeguards (IMPLEMENTED + TESTED)
- Reads only four public views; writes only through `sp_place_order`. The public MySQL account cannot read any table (proved in the Phase 2A tests and again by the field-level scans here).
- Strict input schemas: client-supplied price, total, status, fee, token or any unknown field -> 400, nothing is created. Quantities 1 to 100000, 1 to 50 lines, phone/name/address rules, control characters refused.
- Order confirmation only by 32-char lowercase-hex token (exact match enforced in code because MySQL text comparison ignores case). Order numbers, numeric ids, wrong-case, short, long, injection-style tokens all give the same 404. Tokens are masked in logs. Public routes cannot modify or cancel anything (no such route).
- Rate limits: general, checkout (per hour) and token lookups (per 15 minutes) make guessing tokens impractical on top of 128-bit entropy.
- No session or cookie is ever created for public requests.

## 6. Database security (see the Phase 2A document for detail)
Least-privilege accounts; parameterized statements only (`execute` + `?`); `multipleStatements` off; connections forced to UTC and strict SQL mode; `max_execution_time` 15 s for reads; append-only history, frozen orders, ledger-guarded stock, one active owner, bcrypt-only hash column, all enforced inside MySQL. The owner account cannot delete orders/sales/ledger rows, cannot edit the audit log, cannot change stock numbers directly, and cannot alter the schema (tested in Phase 2A).

## 7. Request and transport hardening (IMPLEMENTED + TESTED)
Helmet (strict CSP for an API, `nosniff`, no referrer, HSTS, frame denial), no `X-Powered-By`, `Cache-Control: no-store` on everything, exact-origin CORS allow-list with credentials only for listed origins, 50 kb JSON limit, JSON-only writes, odd methods refused, malformed/too-large bodies answered generically, query/path validation (arrays, junk, over-long values rejected), safe LIKE handling, per-IP rate limits.

## 8. Production deployment and reverse-proxy assumptions
Development and production profiles are separated in `.env.example`.
- **TLS ends at a reverse proxy** (nginx, Caddy, a hosting platform). Node listens on `127.0.0.1` over plain http; only the proxy can reach it.
- The proxy must **overwrite** (not append to) `X-Forwarded-For` and `X-Forwarded-Proto`, redirect http to https, and forward `Host`. Set `TRUST_PROXY=<number of proxies>` (usually `1`). Too low: logins answer `HTTPS_REQUIRED`. Too high: clients can spoof their IP (rate limits) and protocol.
- Production settings: `NODE_ENV=production`, `COOKIE_SECURE=true` (the server refuses to start otherwise), `SESSION_COOKIE_NAME=__Host-dd.sid`, `BCRYPT_COST>=12` (refused below), `CORS_ORIGINS` = exact https origins, a long random `SESSION_SECRET`, `COOKIE_SAMESITE=strict` unless the website and API are on different sites (then `lax`, and the website origin must be in `CORS_ORIGINS`).
- Also: run Node as a non-root user; keep MySQL off the public internet and restrict the two app accounts by host; keep `.env`, backups and dumps outside web-served folders; rotate `SESSION_SECRET` if it leaks (everyone is logged out); run `npm audit` after installing.
- WRITTEN, NOT YET RUN: `tests/auth-https.test.js` starts the production configuration over a real TLS socket (throw-away certificate) and through the proxy assumption.

## 9. Known limits (read these)
- **Not verified end to end in the delivery environment** (section 10). Treat the system as unproven until the full suite passes on your machine.
- Rate-limit counters are per process (several Node processes need a shared store). Lockout counters are in MySQL and are shared.
- An attacker who knows the owner's email can lock the account (15 minutes) or trigger the per-email throttle by sending bad passwords. That is the price of lockout; the IP limit slows it and `owner-admin.js unlock` or waiting clears it.
- Timing: the bcrypt comparison is equalised, but a login for an existing account also performs one extra small database write on failure; this is not hidden.
- Anonymous visitors who call `GET /api/auth/csrf` create a small session row (limited to 60 per 15 minutes per IP). Expired rows are cleared every 15 minutes by the session store.
- Password-change session purge uses a `JSON_EXTRACT` query on the session data; if it ever fails, the guard's `password_changed_at` check still rejects the old sessions.
- The owner cannot reset a forgotten password by e-mail (no mail system); recovery is the admin command on the server.
- No two-factor authentication, no "remember me", no IP allow-listing. A single owner account only.
- `package-lock.json` still reflects Phase 2B: run `npm install` once to add `bcrypt` to it (`npm ci` fails until then).
- The Phase 1 website (`login.html`, `js/common.js`) still contains its **client-side demo login**; it grants nothing on this API but must be removed in Phase 2D, where the frontend is connected to `/api/auth/*`.
- Audit writes are best-effort; confirmation tokens do not expire; the tests prove only the listed behaviours and are not a penetration test.

## 10. Verification status
See `docs/TEST-REPORT-2C.md` for the requirement-by-requirement table. In short: **63 dependency-free tests ran and passed; the integration suites (`auth-integration`, `auth-https`, `auth-config`) and the Phase 2B regression suites were NOT run in the delivery environment** (no MySQL server, no npm packages, no network). The one existing test that had to change is described there.
