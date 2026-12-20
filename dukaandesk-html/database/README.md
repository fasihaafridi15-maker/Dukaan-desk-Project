# DukaanDesk database (Phase 2A)

**Status:** the MySQL database layer is written and tested (see `docs/TEST-REPORT.md`).
**Not started yet:** the Node/Express backend, login/API code and frontend connection (Phase 2B onwards). The website still runs on Phase 1 demo data.

## Where to put it
Unzip so the `database` folder sits **inside your DukaanDesk project folder, next to `index.html`**. Only `tests/catalog-compat.sh` needs the project's `js/` and `images/` folders next to it; everything else works on its own.

## Requirements
- **MySQL 8.0.16 or newer** (tested on 8.0.46 only). CHECK constraints are not enforced before 8.0.16. MariaDB and MySQL 5.7 are not supported. MySQL 8.4/9 are untested.
- Keep MySQL's default **strict SQL mode** on.
- A MySQL **admin account** for installing (it creates triggers/procedures; with binary logging on, MySQL needs SUPER for triggers).
- A terminal with `bash` and the `mysql` command (Windows: Git Bash, which comes with Git for Windows, or WSL; **not tested on Windows**).

## 1. Install the database (safe to run again)
In the `database` folder:

    MYSQL_CMD="mysql -u root -p" ./migrate.sh

It creates the `dukaandesk` database if needed and applies every migration that has not been applied yet. Running it again applies nothing. Useful options: `--status` (show applied/pending, change nothing), `--db NAME` (use a different database).

How it protects you: each migration is recorded with a SHA-256 checksum; if an already-applied file is edited later the runner **stops** with an error. Never edit an applied migration; add a new numbered file (`011_...sql`) instead. MySQL cannot undo table changes: if a migration fails halfway, restore your backup (or drop the new database and start again). Run one copy of the runner at a time. The old `install-all.sql` was removed because it failed when run twice.

## 2. Create the two limited MySQL accounts (do this before Phase 2B)
The backend will connect with these, **never** as root:

    DD_PUBLIC_PASSWORD='<long-random-password-1>' DD_OWNER_PASSWORD='<long-random-password-2>' MYSQL_CMD="mysql -u root -p" \
      ./security/setup-db-users.sh dukaandesk dukaandesk_public dukaandesk_owner

Passwords must be 16+ characters and different. They are read from the environment only; put them in your local `.env` (never in Git).

## 3. Create the owner (planned, Phase 2C)
A setup script will ask for your email and password, hash the password with bcrypt, and call `sp_create_owner`. The database refuses anything that is not a bcrypt hash. No owner or password exists in this repository.

## 4. Check health any time (read-only)

    mysql -u root -p dukaandesk < checks/integrity-checks.sql      # should print nothing

## 5. Run the tests (safe: disposable databases only)

    MYSQL_CMD="mysql -u root -p" MYSQL_CONN="" ./tests/run-tests.sh
    MYSQL_CMD="mysql -u root -p" ./tests/catalog-compat.sh

They create databases named `dukaandesk_test_<random>`, refuse any other name, and drop only what they created. They do not change your real `dukaandesk` database (the main test proves this by comparing it before and after, when it exists). If the temporary-account tests cannot connect, set `MYSQL_CONN` (for example `-h 127.0.0.1 -P 3306`). Takes a few minutes.

## Folder map
| Path | What |
|---|---|
| `migrations/` | 000-007 original, 008-010 corrections and new features. `APPLIED-CHECKSUMS.txt` pins 000-007 |
| `migrate.sh` | migration runner |
| `security/setup-db-users.sh` | creates least-privilege MySQL accounts |
| `checks/integrity-checks.sql` | read-only health checks |
| `tests/` | `run-tests.sh`, `catalog-compat.sh`, and the last real output of each |
| `docs/` | design, security design, backend contract, backup/recovery, test report, change list |

Not included yet (planned): demo seed data for orders/sales/expenses, the owner setup script, any Node code. The 62 products can be loaded (proved by `catalog-compat.sh`), but a permanent seed script is not written.
