# Migrations

The database schema lives in **`../database/migrations/`** (Phase 2A, reviewed and tested). It is the single source of truth, so it is deliberately not copied here.

- Apply: `npm run migrate` (checks history and checksums, never reruns an applied file, refuses edited files).
- Look: `npm run migrate:status`.
- To change the schema later, add a NEW numbered file (`011_...sql`) in `../database/migrations/`. Never edit an applied one.
