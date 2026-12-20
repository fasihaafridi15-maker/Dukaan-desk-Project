# What the Phase 2B backend must do (the database contract)

The database now enforces the money and stock rules itself. The backend must **call these procedures** for the operations below and must not re-implement them with plain INSERT/UPDATE statements (the limited accounts cannot, and an admin account bypasses the protection).

## Connection rules
- Two pools: **public** account (public routes only) and **owner** account (owner routes only).
- Every connection: `SET time_zone='+00:00'` (mysql2 option `timezone: 'Z'`), strict SQL mode, `multipleStatements: false`.
- Use parameterized calls: `CALL sp_x(?, ?, ?)`. Pass the item list as one bound parameter (`JSON.stringify(items)`). Never build SQL from request data.
- Call procedures with **no open transaction** (they start and finish their own).
- Business dates for display and reports are Pakistan time (UTC+5); times are stored in UTC.

## Procedures
| Procedure | Who may run it | What it does |
|---|---|---|
| `sp_place_order(name, phone, email, city, address, items_json)` | public | COD order. Prices, fee, totals and stock checked/calculated in the database. Returns `order_number, public_token, subtotal, delivery_fee, total` |
| `sp_get_order_by_token(token)` | public | The buyer's own confirmation (header + items). Wrong token = no rows |
| `sp_owner_place_order(..., items_json, user_id)` | owner | Owner "Create order" |
| `sp_change_order_status(order_id, new_status, user_id, note)` | owner | `processing`, `completed`, `cancelled`; cancelling restores stock once |
| `sp_record_sale(method, items_json, sold_at_or_NULL, user_id)` | owner | Walk-in sale |
| `sp_void_sale(sale_id, user_id, reason)` | owner | Void + restore stock once |
| `sp_receive_purchase(supplier_id, date, items_json_with_unit_cost, user_id)` | owner | Adds stock + creates the linked expense |
| `sp_adjust_stock(product_id, delta, reason, user_id)` / `sp_set_stock(product_id, new_qty, reason, user_id)` | owner | Manual stock change with ledger row |
| `sp_login_failed(user_id, max_attempts, lock_minutes)` / `sp_login_succeeded(user_id)` | owner | Atomic lockout counters |
| `sp_financial_summary(from_date, to_date)` | owner | One row of report figures (Pakistan dates, inclusive) |
| `sp_create_owner(email, bcrypt_hash, name)` | setup script, admin only | One-time owner creation |

Items JSON: `[{"product_id":1,"quantity":2}]` (purchases also `"unit_cost":450.00`). Max 50 lines, quantity 1 to 100000. Duplicate products are merged for orders/sales and refused for purchases. The caller can never send a price.

## Error codes (SQLSTATE 45000, `MYSQL_ERRNO`), map to HTTP
51001 invalid input 400 | 51002 not found 404 | 51003 status change not allowed 409 | 51004 not enough stock 409 | 51005 product unavailable 409 | 51007 supplier unavailable 409 | 51041 sale already voided 409 | 51006 server setup problem 500 | 51010-51075 attempt to break a database rule 409/500 (log it, show a generic message).
Any other database error: log server-side, return a generic 500. Never forward MySQL messages to the browser.

## Reading data
- Public routes read only `v_public_categories`, `v_public_products`, `v_public_product_images`, `v_public_shop`.
- Owner routes may `SELECT` tables directly (they have read access) and the report views `v_revenue_ledger`, `v_order_value_ledger`, `v_expense_ledger`, `v_best_sellers`, `v_inventory_valuation`, `v_low_stock`.
- Never `SELECT *` from `users`; never send `password_hash`, `cost` (to public), or `public_token` of other people.

## Money definitions (implemented in `sp_financial_summary` and the views)
- **Non-cancelled order value**: online orders booked in the period (pending + processing + completed), dated when placed. Not revenue.
- **Items revenue**: completed online orders (dated when completed) + non-voided walk-in sales. Delivery fees excluded. Pending and cancelled orders and voided sales never count.
- **Gross profit** = items revenue - cost of goods sold (cost snapshots taken when the order or sale was made).
- **Operating expenses** = expenses not in a stock-purchase category. **Stock purchases** are shown separately and never subtracted from profit (their cost enters profit when the goods are sold).
- **Net profit** = gross profit - operating expenses. A second figure, `net_profit_incl_delivery_fees`, adds delivery fees collected.
- **Net cash flow** = cash in (completed order totals including delivery, plus walk-in sales) - all expenses including stock purchases.
