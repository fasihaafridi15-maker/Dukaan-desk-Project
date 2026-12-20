# Phase 2C test report

## Read this first: what was and was not run
The environment this phase was built in had **no MySQL server, no npm packages (`express`, `mysql2`, `bcrypt`, `zod`, ...) and no network**, and package installs were refused. Therefore:

| Suite | Tests | Status |
|---|---|---|
| `tests/auth-unit.test.js` (new, no database or packages needed) | 63 | **RUN: 63 passed, 0 failed.** Raw output: `docs/last-test-run-2c-unit.txt` |
| `node --check` on all 108 JavaScript files | 108 | **RUN: no syntax errors** |
| `node scripts/scan-secrets.js` | n/a | **RUN: 0 new findings** (1 known Phase 1 website item, unchanged) |
| `tests/auth-integration.test.js` (new, real MySQL + bcrypt + HTTP) | 54 tests in 9 describe blocks | **NOT RUN** |
| `tests/auth-https.test.js` (new, real TLS) | 4 | **NOT RUN** |
| `tests/auth-config.test.js` (new, needs `zod`) | 6 | **NOT RUN** |
| Phase 2B backend suites (207 tests, 11 files) as regression | 207 | **NOT RUN here.** Last known result: 207 passed (Phase 2B report) |
| Phase 2A database tests (279) and catalogue check (11) | 290 | **NOT RUN here.** The migrations were not modified (checked: all SHA-256 checksums still match `APPLIED-CHECKSUMS.txt`, test "migrations are byte-for-byte unchanged", RUN) |
| `npm audit` | n/a | **NOT RUN.** `bcrypt@^6` is a new dependency |

So the statement "Phase 2B still passes" is **not demonstrated by this delivery**. It is expected, because the changes to existing code are small and listed below, but you must run `npm test` to know. The new integration tests were never executed either, so a few of them may contain mistakes of their own; if one fails, check the test as well as the code.

How to run everything:

    npm install
    TEST_DB_ADMIN_USER=root TEST_DB_ADMIN_PASSWORD=... npm test        # all suites, incl. 2B regression
    node --test tests/auth-unit.test.js                                 # the part that needs nothing

## Changes to existing files (so you can review the regression risk)
| File | Change |
|---|---|
| `src/middleware/auth.js` | guard and CSRF moved to `guard.js` / `csrf.js`, re-exported under the same names. Guard behaviour is the same plus: also rejects a session older than `password_changed_at` (only when the session carries the new `pwdChangedAt` field, so Phase 2B test sessions behave as before); `req.owner` also has `email`. CSRF: same checks plus a `Sec-Fetch-Site` rule when no `Origin` is sent |
| `src/app.js` | mounts `/api/auth`; owner chain gains `requireJsonBody` after CSRF; one shared session middleware |
| `src/config/index.js` | new variables with defaults (`BCRYPT_COST`, lockout, rotation, login limits); production refuses `BCRYPT_COST < 12` |
| `src/middleware/rateLimit.js` | four new limiters; the existing four unchanged |
| `src/services/audit.service.js` | new `recordAuth`; `record` behaves as before |
| `src/services/index.js`, `src/controllers/index.js` | register `auth` |
| `src/server.js` | one warning line (production without `TRUST_PROXY`) |
| `scripts/generate-api-docs.js`, `docs/API-intro.md`, `docs/API.md`, `README.md`, `SECURITY.md`, `.env.example`, `package.json` | documentation / dependency (`bcrypt`) / scripts |
| **`tests/security.test.js`: ONE existing test edited** | `no code path creates an owner, hashes a password, or defines a login route in Phase 2B`. Its premise ("no login code exists") is exactly what Phase 2C replaces, so it would fail by design. It now runs the **same scan with the same patterns** over every file except an explicit allowlist of the seven Phase 2C auth files (listed in the test). The stricter rule remains for seeds, other services, routes and scripts. No other existing test or helper was changed; no test was skipped or removed |

`src/routes/owner/*`, controllers/services/validators for business data, all migrations and `tests/helpers.js` are unchanged. `API.md` was regenerated from the route files with temporary stand-in modules for `express`/`zod` (kept outside the project) because the real ones were not installed; run `npm run docs:api` to regenerate it with the real packages.

## Requirement by requirement
Status: **R** = run here and passed, **W** = written, not run.

| Requirement | Where it is tested | Status |
|---|---|---|
| Password policy (length, bytes, classes, common, name/email) | `auth-unit` "password policy" (8) | R |
| bcrypt hashing, no plaintext stored/returned | `auth-unit` "password service", "owner setup"; `auth-integration` "owner setup" (hash format `$2b$10$`, verifies, absent from users/audit tables) | R (logic with fake bcrypt) / W (real bcrypt) |
| Owner setup and duplicate setup prevention | `auth-unit` "owner setup (admin-only)" (4); `auth-integration` "owner setup" (DB refuses 2nd active owner, weak password refused, no register routes, web accounts cannot INSERT/read users) | R / W |
| No hard-coded or default credentials | `auth-unit` static checks (migrations, seeds, src, `.env.example`) | R |
| Successful and failed login, generic messages, no enumeration | `auth-unit` "auth service" + "auth controller" (identical error for 4 reasons; one bcrypt compare on every path); `auth-integration` "login and logout" (identical responses for unknown/wrong/inactive/locked) | R / W |
| Rate limiting and account lockout | `auth-unit` (lockout procedure calls, locked account refuses the correct password, no extension); `auth-integration` "lockout and rate limiting" (per IP, per email, CSRF endpoint, password change) | R (logic) / W |
| Session regeneration, fixation prevention | `auth-unit` controller test (regenerate before writing owner data); `auth-integration` "session regeneration" (old id dead, attacker-chosen id never adopted, ids 256-bit) | R / W |
| Session expiry (idle, absolute), rotation, invalidation | `auth-unit` guard + controller; `auth-integration` (expired row, 13 h session, rolling, rotation keeps absolute lifetime, forged cookies) | R / W |
| Logout | `auth-unit` controller; `auth-integration` (cookie cleared, replay of old cookie refused, row deleted, needs CSRF) | R / W |
| Password change invalidates sessions | `auth-unit` service + controller + guard (older `password_changed_at`); `auth-integration` (two browsers, restored stale row still refused) | R / W |
| CSRF delivery, rejection of invalid tokens, Origin, content type | `auth-unit` CSRF + JSON-only (12); `auth-integration` "CSRF" (login and owner writes) | R / W |
| Authorization on all 56 owner routes | `auth-unit` static (56 counted, mount order); `auth-integration` "authorization of every owner route" (public, pre-login session, logged-in, missing/wrong CSRF, after logout/deactivation/password change: all from the live registry) | R (static) / W |
| Deactivated owner sessions | `auth-unit` guard; `auth-integration` "deactivated owner" | R / W |
| Cookie security flags | `auth-integration` "cookie security flags" (dev, production-style, `__Host-`), `auth-https` | W |
| Audit logging without sensitive data | `auth-unit` controller (reason codes only); `auth-integration` "audit logging" (scans audit rows and captured logs for passwords, hash, cookie, sid, CSRF tokens, attempted email) | R / W |
| Public users vs owner resources | `auth-integration` (no cookie, forged headers, anonymous session; public API sets no cookie; CORS) | W |
| Production over HTTPS, reverse proxy | `auth-https` (real TLS with a throw-away certificate; proxy emulation; spoofed header ignored with `TRUST_PROXY=0`), `auth-config` | W |
| Generic errors, no stack/SQL | `auth-integration` (dead DB during login gives generic 500) plus Phase 2B tests | W |

## Not covered by any test (honest gaps)
- The interactive hidden password prompt of `owner-admin.js` (needs a terminal).
- Timing equality of login responses (only the "one bcrypt compare per path" property is tested, not wall-clock time).
- Behaviour with several Node processes, a real browser, or a real nginx/Caddy.
- Automatic hash re-cost when `BCRYPT_COST` is raised later (not implemented).
