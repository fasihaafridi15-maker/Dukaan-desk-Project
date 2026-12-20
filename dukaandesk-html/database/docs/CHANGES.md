# Change list: Phase 2A review and corrections

## Files
**Unchanged (byte-identical, verified by checksum):** `migrations/000` to `007`.

**Added**
- `migrations/008_corrections_and_guards.sql`, `009_business_procedures.sql`, `010_public_and_reporting_views.sql`
- `migrations/APPLIED-CHECKSUMS.txt`
- `migrate.sh`
- `security/setup-db-users.sh`
- `tests/run-tests.sh`, `tests/catalog-compat.sh`, `tests/catalog-to-sql.js`, `tests/last-test-run.txt`, `tests/last-catalog-compat-run.txt`
- `docs/SECURITY-DESIGN.md`, `docs/BACKEND-CONTRACT.md`, `docs/BACKUP-AND-RECOVERY.md`, `docs/TEST-REPORT.md`, `docs/CHANGES.md`

**Modified:** `README.md` (rewritten), `checks/integrity-checks.sql` (7 checks became 17, read-only), `docs/PHASE-2A-DATABASE-DESIGN.md` (rewritten and corrected).

**Removed:** `install-all.sql` (failed when run twice), `checks/constraint-tests.sh` (deleted rows in the real `dukaandesk` database; replaced by `tests/run-tests.sh`, which only uses disposable databases).

## Problems from the issue report and how each was fixed
1. Sequence off-by-one: column renamed `last_number`, set to 1042 / 310 / 104 (only if still at the old untouched value); next number = last + 1. Tested.
2. shop_settings: default Al-Noor row inserted by 008 (never overwrites an edited row), delete blocked by trigger. Tested.
3. Unsafe test script: replaced. Disposable random-name databases only; name pattern enforced; real database fingerprinted before and after.
4. Repeat-safe migrations: `migrate.sh` skips applied files; `install-all.sql` removed.
5. Hard-coded `USE dukaandesk`: runner points files at the chosen database; 008 onwards contain no `USE`.
6. Tracking: checksum column; an edited applied migration stops the run. Tested.
7. Time zone: documented as a Phase 2B connection requirement; procedures set timestamps with `UTC_TIMESTAMP()`. Not tested with a non-UTC session.
8. Supplier phone format CHECK added.
9. No public/owner separation: public views, public MySQL account, owner account with limited rights (`security/setup-db-users.sh`). Tested with real accounts.
10. Plaintext password risk: CHECK allows only bcrypt format with cost 10+. Tested.
11. One owner only: unique generated column. Tested.
12. History tables not protected: append-only triggers on ledger, order history, order/sale/purchase items, audit log; orders, sales, purchases cannot be deleted. Tested.
13. Direct edits bypassing rules: triggers freeze order totals/customer details, enforce status rules, guard purchase-linked expenses, require a ledger row for any stock change. Tested.
14. Token generation: `RANDOM_BYTES(16)`, format CHECK.
15. Lockout counters: `sp_login_failed` / `sp_login_succeeded`. Tested.
16. Duplicate stock restore: procedures with row locks, plus unique ledger keys. Tested including 6 parallel requests.
17. Reporting: `v_sales_ledger` (counted pending orders as revenue) dropped; new revenue, order-value and expense ledgers, best sellers, inventory valuation and `sp_financial_summary` with separate revenue/order value/cash flow and stock purchases excluded from profit. Tested with hand-computed values.
18-22. Documentation corrected: seed script is not written (stated plainly); runner is a shell script, not Node; unsafe test removed; Phase 1 behaviours verified against the code; install method updated.

## Behaviour changes to be aware of
- Reports count revenue only for completed orders (Phase 1 counted pending ones). Order value is shown separately.
- Orders cannot move backwards or out of completed/cancelled (Phase 1 allowed any change).
- "Delete product" becomes archive.
- The confirmation page must use a secret token, not the order number.
- Stock can only change through the procedures.
- These apply when the backend is connected (Phase 2B). The frontend has not been touched.
