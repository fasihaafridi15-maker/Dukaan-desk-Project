# Phase 2A test report

Everything below was **actually executed**. Raw output of the final runs is in `tests/last-test-run.txt` and `tests/last-catalog-compat-run.txt`.

**Environment:** Linux (Ubuntu 24.04), MySQL Community 8.0.46, default strict SQL mode, binary logging on (MySQL 8 default), tests run as the MySQL root account over a local socket, sessions set to UTC. The final run was made from a **freshly extracted copy of the ZIP** placed next to a copy of the project's `js/` and `images/` folders.

**Result: `tests/run-tests.sh` 279 passed, 0 failed, 6 not tested. `tests/catalog-compat.sh` 11 passed, 0 failed.**

## Your 16 required areas
| # | Area | Result | Where (section in `run-tests.sh`) |
|---|---|---|---|
| 1 | Fresh database installation | PASS | 1-3 (22 tables, 10 views, 11 migrations) |
| 2 | Migration execution and tracking | PASS | 1-3 (every migration recorded with a SHA-256 that equals the file's) |
| 3 | Repeated migration execution | PASS | 1-3 (second run applies 0; tracking table unchanged; an edited applied file is refused; upgrade from the original 000-007 to 010 works) |
| 4 | Foreign key integrity | PASS | 4-6 (unknown category/order/product refused; cannot delete referenced rows) |
| 5 | Unique constraints | PASS | 4-6 (SKU, category, supplier, only one active owner, one expense per purchase, duplicate cancel/void ledger rows ...) |
| 6 | CHECK constraints | PASS | 4-6 (prices, costs, stock, phones, dates, bcrypt-only hashes, order arithmetic, token format ...) |
| 7 | Sequence counter correctness | PASS | 7-8, 7/10 (first order DD-1043, sale S-311, PO-105; failed attempts leave no gaps; 3 parallel orders got 3 distinct numbers) |
| 8 | shop_settings row availability | PASS | 7-8 (present after install, cannot be deleted, no second row, still editable) |
| 9 | Inventory consistency | PASS | 9 (direct stock edits refused; ledger append-only; ledger sum equals stock; running totals match) |
| 10 | Order cancellation and stock restoration | PASS | 10-11 |
| 11 | Duplicate cancellation prevention | PASS | 10-11 (procedure, direct SQL, ledger unique key, and 6 parallel cancels: exactly 1 succeeded, stock restored once) |
| 12 | Sales voiding and stock restoration | PASS | 12 (also 6 parallel voids: exactly 1 succeeded) |
| 13 | Purchase and expense consistency | PASS | 13 |
| 14 | Reporting calculations | PASS | 14 (15 figures checked against hand-computed values; pending, cancelled and voided excluded; stock purchase not subtracted from profit) |
| 15 | Public data exposure and private separation | PASS | 15 (53 checks using two real temporary MySQL accounts: public and owner) |
| 16 | Test script isolation | PASS | 16 (see below) |

Also run: owner login-lockout counters (4), backup and restore round trip (8), integrity checks proven able to fail on deliberately damaged data (3), concurrency (8), and loading all 62 Phase 1 products with their image paths (11, `catalog-compat.sh`).

## How isolation was verified (area 16)
Every database the scripts create is named `dukaandesk_test_<8 random hex>`, created with a plain `CREATE DATABASE` (fails if the name exists), and the only databases and MySQL users dropped are the ones the script created. The name check is tested (it rejects `dukaandesk` and injection-style names). The real `dukaandesk` database existed on the test server: its table list, update times and row counts were identical before and after the run. This proves no table was added, removed or written. It does not prove byte-identical contents; the scripts contain no statement that targets `dukaandesk`.

## Problems the testing found (and what was done)
- **A real bug in my new procedures:** stock changes used an unsigned multiplication and failed on the first order (`BIGINT UNSIGNED value is out of range`). Fixed with an explicit signed cast in migration 009 (never applied anywhere outside testing).
- `last_value` is a reserved word in MySQL 8, so the first version of migration 008 failed to apply. Renamed the column to `last_number` (008 had never been applied).
- Test-script mistakes of mine, not database faults: a wrong checksum-file path, a wrong expected error code for a direct negative stock write, and six hand-computed stock/total expectations that forgot earlier orders. The first full run had 79 failures, mostly cascading from the real bug; the harness was corrected and re-run until 0 failed. No test was weakened to hide a failure: the corrected expectations are read from the database at test time or recomputed by hand.

## NOT TESTED (and why)
- Windows, Git Bash, MySQL Workbench: only Linux was available.
- MySQL 8.4 / 9, MariaDB, MySQL 5.7: only 8.0.46 was available (MariaDB and 5.7 are unsupported).
- Replication / replica servers: single server only.
- A server or session whose time zone is not UTC: all sessions were set to UTC; Phase 2B must do the same.
- Non-strict `sql_mode`.
- Scheduled/automatic backups: none exist in this project. Only the manual dump and restore was tested.
- Anything in Phase 2B or later: no backend, login, sessions, CSRF, rate limiting, API or frontend integration exists yet, so none of that was tested. `docs/SECURITY-DESIGN.md` lists each as PLANNED.

## What the tests do not prove
They are not exhaustive and do not show the absence of bugs. Reporting was checked on one small hand-computed dataset. Concurrency was tried with 6 parallel sessions. The privilege tests cover the listed statements, not every possible one. Passing tests here say nothing about the security of the future backend.
