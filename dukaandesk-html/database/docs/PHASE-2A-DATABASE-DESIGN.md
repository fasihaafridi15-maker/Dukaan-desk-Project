# DukaanDesk Phase 2A: Database Design (reviewed and corrected)

Status: database layer implemented and tested (see `TEST-REPORT.md`). Backend, authentication API and frontend integration have **not** been started.
Database: MySQL 8.0.16+ (tested on 8.0.46), utf8mb4, InnoDB, strict SQL mode.

## 1. What the existing project needs
Plain HTML/CSS/JavaScript, no build step. All Phase 1 data lives in `js/common.js` and `js/catalog.js` (62 products, real photos under `images/products/<category>/`). Verified in the code: any order status can currently change to any other (including un-cancelling), non-cancelled orders (even pending) count as sales, the delivery rule is "free when the items total is at or above Rs. 5,000, else Rs. 250", and the confirmation page URL is `#/confirmation/DD-1042` (a guessable order number).

| Frontend module | Tables / objects |
|---|---|
| Storefront | `v_public_products`, `v_public_categories`, `v_public_product_images`, `v_public_shop` |
| Checkout (COD) | `sp_place_order` -> customers, orders, order_items, inventory_movements, order_status_history |
| Orders (owner) | orders, order_items, order_status_history, `sp_change_order_status` |
| Products / Inventory | products, product_images, inventory, inventory_movements, `sp_adjust_stock`, `sp_set_stock` |
| Sales (walk-in) | sales, sale_items, `sp_record_sale`, `sp_void_sale` |
| Suppliers + purchases | suppliers, purchases, purchase_items, `sp_receive_purchase` |
| Expenses | expenses, expense_categories |
| Customers | customers |
| Reports / Dashboard | `v_revenue_ledger`, `v_order_value_ledger`, `v_expense_ledger`, `v_best_sellers`, `v_inventory_valuation`, `v_low_stock`, `sp_financial_summary` |
| Settings | shop_settings |
| Owner login | users, sessions, `sp_login_failed`, `sp_login_succeeded`, `sp_create_owner` |
| Security | audit_logs |

Not stored in MySQL: DeskAI chat history and the shopping cart (browser only; DeskAI's backend is handled separately).
Counts: 22 tables, 10 views, 19 procedures, 24 triggers.

## 2. Relationships
```mermaid
erDiagram
  categories ||--o{ products : has
  products ||--o{ product_images : has
  products ||--|| inventory : "stock of"
  products ||--o{ inventory_movements : ledger
  customers ||--o{ orders : places
  orders ||--|{ order_items : contains
  orders ||--o{ order_status_history : timeline
  products ||--o{ order_items : "snapshotted in"
  sales ||--|{ sale_items : contains
  products ||--o{ sale_items : "snapshotted in"
  suppliers ||--o{ purchases : supplies
  purchases ||--|{ purchase_items : contains
  purchases ||--o| expenses : "creates"
  expense_categories ||--o{ expenses : groups
  orders ||--o{ inventory_movements : causes
  sales ||--o{ inventory_movements : causes
  purchases ||--o{ inventory_movements : causes
  users ||--o{ audit_logs : performs
```
Standalone: `shop_settings` (one row), `sequences`, `sessions`, `schema_migrations`.

## 3. Rules the database enforces (all tested)
1. **Order status rules (approved):** pending -> processing -> completed; pending or processing -> cancelled. Completed and cancelled are final. Enforced in `sp_change_order_status` and again by a trigger on direct UPDATEs.
2. **Cancellation restores stock exactly once:** row lock + status check + a unique ledger key (order, product, movement type). Six parallel cancel requests: one wins, stock restored once.
3. **Sale voiding** keeps the sale and its items, marks it void, restores stock exactly once (same three protections). Sales cannot be edited or deleted.
4. **Stock only changes with a ledger row.** A trigger refuses any change to `inventory.quantity` that does not match the newest `inventory_movements` row; the ledger is append-only; `quantity >= 0` is a CHECK. Six parallel orders for three units: three succeed, stock ends at 0.
5. **Prices and totals come from the database.** `sp_place_order`/`sp_record_sale` read price and cost from `products`, merge duplicate lines, apply the delivery rule from `shop_settings`, and snapshot SKU, name, price and cost on each line. The caller cannot supply a price. Orders cannot be changed afterwards (totals, customer details), only moved along the status rules.
6. **Purchases and expenses stay together:** `sp_receive_purchase` adds stock and creates the linked "Stock purchase" expense in one transaction. That expense cannot be edited in amount/category or deleted, and a purchase cannot be edited or deleted.
7. **Sequences:** `sequences.last_number` holds the last number used; the next is last + 1 (first online order DD-1043, sale S-311, purchase PO-105). Failed attempts consume no numbers.
8. **shop_settings** always has exactly one row (installed by migration 008, delete blocked, second row refused).
9. **One active owner only; only bcrypt hashes** (cost 10+) can be stored.
10. **Products are archived, not deleted;** a product, customer or category with history cannot be deleted. New products automatically get an inventory row.

## 4. Decisions (as approved or proposed in the first review; now implemented)
- Order status rules: as in section 3.1.
- **Revenue:** only completed online orders and non-voided walk-in sales. Non-cancelled order value (pending + processing + completed) is reported separately and is not revenue. This **changes Phase 1 behaviour**, where pending orders counted as sales.
- **Profit:** gross profit = items revenue - cost of goods sold; net profit = gross profit - operating expenses; stock purchases are excluded from profit and shown in the cash-flow view. Delivery fees are reported separately; a second figure adds them to net profit.
- Money is `DECIMAL`, PKR. Times are UTC; business days are Pakistan time (UTC+5, no daylight saving at present).
- Customers are identified by mobile number (`03XXXXXXXXX`); an existing customer's saved details are never overwritten by a new order (the order keeps its own copy).

## 5. Migrations
`000`-`007` are the original files and are never edited (`APPLIED-CHECKSUMS.txt`, checked by a test). `008` corrections and guards, `009` procedures, `010` public and reporting views. `migrate.sh` applies pending files only, records checksums, and refuses to continue if an applied file changed.

## 6. Phase 1 demo data issues the future seed must handle (found by analysing the Phase 1 data)
- Replaying the demo orders/sales/purchases from the Phase 1 stock numbers needs a negative opening stock for three products (cl3, ac3, el2): use opening 0 plus a dated stock-count correction so final stock equals Phase 1.
- All 14 demo orders have delivery fee 0 although 5 are under Rs. 5,000: the seed must apply the real rule (those totals rise by Rs. 250).
- Demo purchase PO-102 has no matching expense (PO-103 and PO-104 do).
- The seed script is **not written yet.** What exists: `tests/catalog-compat.sh` loads the 62 products (exact names, SKUs, prices, costs, image paths, stock, reorder levels) into a disposable database as a compatibility test.

## 7. Known limitations
- The procedures are the supported write path; an admin/root account can still bypass them. Phase 2B must call them rather than re-implement the logic.
- MySQL cannot roll back DDL: a migration that fails halfway needs a restore.
- Sessions must use UTC (`SET time_zone='+00:00'`); table defaults (`created_at`) follow the session time zone. Not tested with a non-UTC session.
- No refunds or returns after completion; completed orders cannot be cancelled; purchases cannot be voided or edited; no discounts or taxes (Phase 1 has none).
- Append-only triggers also block deleting old audit/ledger rows (for retention you must drop the trigger deliberately).
- Order confirmation tokens do not expire. Limits: at most 50 lines per order/sale/purchase, quantity 1 to 100000 per line.
- Lockout can be abused to lock the owner out (see `SECURITY-DESIGN.md`).
- Search uses `LIKE`; fine for hundreds of products, not tens of thousands.
- Only MySQL 8.0.46 on Linux was tested.
