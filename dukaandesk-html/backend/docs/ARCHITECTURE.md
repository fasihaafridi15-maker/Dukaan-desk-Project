# Backend architecture (Phase 2B)

## Folders
```
backend/
  src/
    server.js            start-up: config, pools, start-up checks, listen, graceful shutdown
    app.js               builds the Express app (middleware order matters, see below)
    config/              environment parsing and validation (zod); refuses unsafe settings
    database/            pool.js (public + owner pools, UTC + strict mode), transaction.js,
                         migrate.js (+ sql-splitter.js), startup-check.js
    middleware/          security (Helmet, CORS, limits), rateLimit, auth (session + owner guard + CSRF),
                         validate, errorHandler, requestLogger
    routes/              registry.js, public/, owner/ (one file per module)
    controllers/         thin: read validated input, call a service, audit, shape the HTTP response
    services/            the SQL and calls to stored procedures (one file per module)
    validators/          zod schemas (strict: unknown fields are rejected)
    utils/               errors, dates (Pakistan time), phone, sql helpers, logger, safePath
  scripts/               migrate.js, seed-demo.js, generate-api-docs.js, capture-examples.js, scan-secrets.js
  seeds/                 phase1-data.js (reads js/catalog.js and js/common.js), demo-seed.js
  migrations/            pointer to ../database/migrations (the schema's single source of truth)
  tests/                 *.test.js (node:test) + helpers.js
  docs/                  API.md, ARCHITECTURE.md, TEST-REPORT-2B.md
```

## Request flow
```
request -> request log (path only, tokens masked) -> Helmet headers -> CORS allow-list -> method guard -> no-store
        -> /api/health
        -> rate limit (general) -> JSON body (50 kb, application/json only)
        -> /api/public/*  : route rate limit (orders / lookups) -> validate (zod, strict) -> controller -> service -> PUBLIC db pool
        -> /api/owner/*   : session -> owner rate limit -> requireOwner (401) -> CSRF + Origin (403) -> validate -> controller -> service -> OWNER db pool -> audit
        -> 404 JSON -> error handler (safe JSON, details only in the server log)
```
- **Two database pools.** The public pool uses the public MySQL account: it can read 4 views and run 2 procedures, nothing else. Even a bug in a public route cannot reach cost, customers, users or the audit log.
- **The database does the money.** Checkout, sales, voids, cancellations, purchases and stock changes call the Phase 2A stored procedures. The backend sends product ids and quantities, never prices or totals, and never writes stock directly.
- **Plain SQL is used only where the owner account is allowed to write directly:** products, categories, suppliers, customers, expenses, settings, product images, audit log.
- **All SQL is parameterized** (`execute` with `?`). The only values placed into SQL text are integers that were validated first (`LIMIT`/`OFFSET`) and column names chosen from fixed whitelists.

## Module -> database operation
| Module | Reads | Writes |
|---|---|---|
| public | `v_public_products`, `v_public_categories`, `v_public_product_images`, `v_public_shop` | `sp_place_order`, `sp_get_order_by_token` |
| products / categories | tables | `INSERT/UPDATE` (no delete; archive instead) |
| inventory | tables, `v_low_stock` | `sp_adjust_stock`, `sp_set_stock`, `UPDATE inventory.reorder_level` |
| orders | tables | `sp_owner_place_order`, `sp_change_order_status` |
| sales | tables | `sp_record_sale`, `sp_void_sale` |
| purchases | tables | `sp_receive_purchase` (stock + linked expense in one transaction) |
| expenses | tables | `INSERT/UPDATE/DELETE` (the database refuses edits to purchase-linked rows) |
| customers / suppliers / settings | tables | `UPDATE` / `INSERT` |
| reports | `v_revenue_ledger`, `v_order_value_ledger`, `v_expense_ledger`, `v_best_sellers`, `v_inventory_valuation`, `v_low_stock` | `sp_financial_summary` |
| audit | `audit_logs` | `INSERT` only |

## Error handling
The services let database errors bubble up. `utils/errors.js` maps the Phase 2A rule numbers (51xxx) and common MySQL errors to safe HTTP errors with fixed messages. Anything else becomes `500 INTERNAL_ERROR`; the log gets the error number/code, never SQL text or customer data.

## Adding an endpoint
Add a zod schema in `validators/`, a method in the service (parameterized SQL or a procedure call), a thin controller method (and `audit.record` for writes), then register the route with `createRouter(ctx.registry, 'owner', base)`. Owner routes inherit the guard because they are mounted under `/api/owner` in `app.js`. Run `npm run docs:api`. The tests that enumerate the registry will then cover the new route automatically.

## Known limitations
Rate-limit counters are in memory (one server process). An audit-log write that fails is logged but does not undo the action. Order confirmation tokens do not expire. The server does not serve the website files (decided in 2D).
