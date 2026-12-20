# DukaanDesk backend (Phase 2C)

Node.js + Express + MySQL API for the existing DukaanDesk website. It follows the reviewed Phase 2A database in `../database`.

**What works now:** the public storefront API (products, categories, shop details, COD checkout, order confirmation by secret token), the complete owner API (56 routes) and, new in Phase 2C, **owner authentication**: setup script, login/logout, server-side sessions, CSRF protection, lockout and rate limiting, password change, audit of security events.
**Read first:** `SECURITY.md` section 10 and `docs/TEST-REPORT-2C.md` say exactly which parts of Phase 2C have been run and which have only been written. Run `npm test` on your machine before relying on any of it.
**Not part of this phase:** connecting the website to the API and removing its demo login (**Phase 2D**), DeskAI backend.

## You need
- **Node.js 20 or newer** (tested with 22) and npm.
- **MySQL 8.0.16 or newer** with the Phase 2A database installed (`../database/README.md`), including the two limited accounts (`database/security/setup-db-users.sh`).
- A terminal in the `backend` folder.

## First-time setup
1. Install the database and the limited accounts by following `../database/README.md` (steps 1 and 2).
2. `npm install` (this adds `bcrypt` to `package-lock.json`; `npm ci` will not work until you have run it once)
3. Copy `.env.example` to `.env` and fill it in (never commit `.env`):
   - `DB_NAME`, `DB_PUBLIC_USER/PASSWORD`, `DB_OWNER_USER/PASSWORD`: the accounts from step 1 (**not root**: the server refuses to start with root).
   - `DB_ADMIN_USER/PASSWORD`: a MySQL admin, used **only** by `npm run migrate` and `npm run seed:demo`.
   - `SESSION_SECRET`: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
   - the `.env.example` has separate DEVELOPMENT and PRODUCTION profiles; production also needs HTTPS and `TRUST_PROXY` (see `SECURITY.md` section 8)
4. `npm run migrate` (applies anything not yet applied; safe to repeat).
5. **Create the owner account:** `npm run owner:create` (see `docs/OWNER-SETUP.md`). Without it nobody can log in.
5b. Optional demo shop (62 products, orders, sales...): `npm run seed:demo`. It only works on an empty shop, never in production, and creates **no** owner account.
6. `npm start`, then open `http://127.0.0.1:3000/api/health` (expect `{"status":"ok"}`) and `http://127.0.0.1:3000/api/public/products`.

The server checks everything at startup and refuses to run (with a clear message) if the database is unreachable, migrations are pending or changed, `shop_settings` is missing, or a connection is root.

## Commands
| Command | What it does |
|---|---|
| `npm start` | run the API |
| `npm run migrate` / `migrate:status` | apply / show migrations (admin account, from `.env`) |
| `npm run seed:demo` | load the Phase 1 demo shop into an empty database |
| `npm run owner:create` | one-time owner setup (also `node scripts/owner-admin.js reset-password|unlock|deactivate|activate`) |
| `npm run docs:api` | rebuild `docs/API.md` from the code |
| `npm test` | run all tests (see below) |
| `node scripts/scan-secrets.js` | look for credentials in source files |

## Running the tests (safe)
Tests create a **brand-new throw-away database** named `dukaandesk_test_<random>` plus two temporary MySQL accounts, and delete them afterwards. They never touch your real `dukaandesk` database. They need a MySQL admin login in the environment:

    TEST_DB_ADMIN_USER=root TEST_DB_ADMIN_PASSWORD=yourpassword npm test
    # optional: TEST_DB_HOST, TEST_DB_PORT, TEST_DB_SOCKET

They also use `bash` and the `mysql` command line (to run `database/security/setup-db-users.sh`). On Windows use Git Bash or WSL (not tested). A full run takes several minutes. `tests/auth-https.test.js` also needs the `openssl` command line tool (it makes a throw-away certificate). `node --test tests/auth-unit.test.js` needs neither MySQL nor a database.

## Troubleshooting
- *"Pending database migrations"* at start: run `npm run migrate`.
- *"The public account cannot read v_public_shop"*: run `database/security/setup-db-users.sh` again for the same database name.
- *"Cannot connect"*: check `DB_HOST`/`DB_PORT` (or `DB_SOCKET`) and the account passwords in `.env`.
- *"must not use the MySQL root account"*: use the limited accounts.
- Browser calls blocked by CORS: add the exact website origin to `CORS_ORIGINS` (for example `http://127.0.0.1:5500` for VS Code Live Server).

## More
`docs/API.md` (every endpoint), `docs/OWNER-SETUP.md`, `docs/ARCHITECTURE.md`, `SECURITY.md`, `docs/TEST-REPORT-2B.md`, `docs/TEST-REPORT-2C.md`.
