-- DukaanDesk Phase 2A | 010: public-safe views and corrected reporting
-- PART 1: what the public storefront may read. The public MySQL account gets SELECT on
--         these views ONLY, so cost, customers, users, sessions, audit logs are unreachable.
-- PART 2: reporting views/procedure with the approved money rules.
-- Business dates use Pakistan time: UTC + 5 hours (Pakistan has no daylight saving at present).

CREATE OR REPLACE VIEW v_public_categories AS
SELECT id, name, slug, cover_image_path, sort_order FROM categories WHERE is_active = 1;

CREATE OR REPLACE VIEW v_public_products AS
SELECT p.id, p.sku, p.name, c.name AS category, c.slug AS category_slug, p.description, p.price,
       (SELECT pi.path FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order LIMIT 1) AS image_path,
       (i.quantity > 0) AS in_stock,
       IF(i.quantity > 0 AND i.quantity <= i.reorder_level, i.quantity, NULL) AS units_left   -- exact stock only shown when low
FROM products p
JOIN categories c ON c.id = p.category_id AND c.is_active = 1
JOIN inventory i  ON i.product_id = p.id
WHERE p.status = 'active';

CREATE OR REPLACE VIEW v_public_product_images AS
SELECT pi.product_id, pi.path, pi.sort_order
FROM product_images pi JOIN products p ON p.id = pi.product_id AND p.status = 'active';

CREATE OR REPLACE VIEW v_public_shop AS
SELECT shop_name, phone, email, address, city, opening_hours, delivery_fee, free_delivery_over, currency FROM shop_settings;

-- ---------------------------------------------------------------------------------------
-- The old v_sales_ledger counted pending/processing orders as revenue. Replace with clear views.
DROP VIEW IF EXISTS v_sales_ledger;

-- COMPLETED REVENUE: completed online orders (dated when completed) + walk-in sales that are not voided.
-- items_revenue never includes delivery fees. cogs uses the cost snapshot taken at sale time.
CREATE OR REPLACE VIEW v_revenue_ledger AS
SELECT 'online' AS channel, o.id AS ref_id, o.order_number AS ref_number, o.completed_at AS recognised_at,
       DATE(DATE_ADD(o.completed_at, INTERVAL 5 HOUR)) AS business_date,
       o.subtotal AS items_revenue, o.delivery_fee AS delivery_fee,
       COALESCE(x.cogs, 0) AS cogs, o.subtotal - COALESCE(x.cogs, 0) AS gross_profit, o.total AS cash_received
FROM orders o
LEFT JOIN (SELECT order_id, SUM(quantity * unit_cost) AS cogs FROM order_items GROUP BY order_id) x ON x.order_id = o.id
WHERE o.status = 'completed'
UNION ALL
SELECT 'walk_in', s.id, s.sale_number, s.sold_at, DATE(DATE_ADD(s.sold_at, INTERVAL 5 HOUR)),
       s.total, 0.00, COALESCE(y.cogs, 0), s.total - COALESCE(y.cogs, 0), s.total
FROM sales s
LEFT JOIN (SELECT sale_id, SUM(quantity * unit_cost) AS cogs FROM sale_items GROUP BY sale_id) y ON y.sale_id = s.id
WHERE s.voided_at IS NULL;

-- NON-CANCELLED ORDER VALUE: every online order that is still alive (pending, processing, completed),
-- dated when placed. This is "orders booked", NOT revenue.
CREATE OR REPLACE VIEW v_order_value_ledger AS
SELECT o.id AS order_id, o.order_number, o.status, o.placed_at,
       DATE(DATE_ADD(o.placed_at, INTERVAL 5 HOUR)) AS business_date,
       o.subtotal AS items_value, o.delivery_fee, o.total
FROM orders o WHERE o.status <> 'cancelled';

-- Every expense, flagged as stock purchase or operating expense.
CREATE OR REPLACE VIEW v_expense_ledger AS
SELECT e.id AS expense_id, e.expense_date AS business_date, c.name AS category, c.is_stock_purchase, e.amount, e.purchase_id, e.description
FROM expenses e JOIN expense_categories c ON c.id = e.category_id;

-- Best sellers from completed orders + non-voided walk-in sales.
CREATE OR REPLACE VIEW v_best_sellers AS
SELECT s.product_id, p.sku, p.name, SUM(s.qty) AS units_sold, SUM(s.revenue) AS items_revenue, SUM(s.cogs) AS cogs, SUM(s.revenue) - SUM(s.cogs) AS gross_profit
FROM (
  SELECT oi.product_id, oi.quantity AS qty, oi.line_total AS revenue, oi.quantity * oi.unit_cost AS cogs
    FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.status = 'completed'
  UNION ALL
  SELECT si.product_id, si.quantity, si.line_total, si.quantity * si.unit_cost
    FROM sale_items si JOIN sales sa ON sa.id = si.sale_id WHERE sa.voided_at IS NULL
) s JOIN products p ON p.id = s.product_id
GROUP BY s.product_id, p.sku, p.name;

CREATE OR REPLACE VIEW v_inventory_valuation AS
SELECT p.id AS product_id, p.sku, p.name, p.status, i.quantity, i.reorder_level,
       i.quantity * p.cost AS stock_value_at_cost, i.quantity * p.price AS stock_value_at_price
FROM products p JOIN inventory i ON i.product_id = p.id;

DELIMITER $$
-- One summary row for an inclusive range of Pakistan business dates. All amounts in PKR.
--   non_cancelled_order_value : online orders booked in the range, any live status (NOT revenue)
--   open_order_value          : the part of that still pending/processing
--   items_revenue             : completed online items + walk-in sales (delivery fees excluded)
--   gross_profit              : items_revenue - cost of goods sold
--   operating_expenses        : expenses that are NOT stock purchases
--   stock_purchases           : money spent buying stock (cash view only; never subtracted from profit)
--   net_profit                : gross_profit - operating_expenses   (stock bought is already counted via COGS when sold)
--   net_cash_flow             : cash in (completed order totals incl. delivery + walk-in) - ALL expenses incl. stock purchases
CREATE PROCEDURE sp_financial_summary(IN p_from DATE, IN p_to DATE)
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to OR DATEDIFF(p_to, p_from) > 3660 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51001, MESSAGE_TEXT = 'Invalid date range';
  END IF;
  SELECT
    r.items_revenue, r.online_items_revenue, r.walk_in_revenue, r.delivery_fees_collected, r.cogs,
    r.items_revenue - r.cogs AS gross_profit,
    ov.non_cancelled_order_value, ov.open_order_value,
    ex.operating_expenses, ex.stock_purchases,
    r.items_revenue - r.cogs - ex.operating_expenses AS net_profit,
    r.items_revenue - r.cogs - ex.operating_expenses + r.delivery_fees_collected AS net_profit_incl_delivery_fees,
    r.cash_in, ex.operating_expenses + ex.stock_purchases AS cash_out,
    r.cash_in - (ex.operating_expenses + ex.stock_purchases) AS net_cash_flow
  FROM
   (SELECT COALESCE(SUM(items_revenue),0) AS items_revenue,
           COALESCE(SUM(CASE WHEN channel='online'  THEN items_revenue END),0) AS online_items_revenue,
           COALESCE(SUM(CASE WHEN channel='walk_in' THEN items_revenue END),0) AS walk_in_revenue,
           COALESCE(SUM(delivery_fee),0) AS delivery_fees_collected,
           COALESCE(SUM(cogs),0) AS cogs, COALESCE(SUM(cash_received),0) AS cash_in
      FROM v_revenue_ledger WHERE business_date BETWEEN p_from AND p_to) r,
   (SELECT COALESCE(SUM(total),0) AS non_cancelled_order_value,
           COALESCE(SUM(CASE WHEN status IN ('pending','processing') THEN total END),0) AS open_order_value
      FROM v_order_value_ledger WHERE business_date BETWEEN p_from AND p_to) ov,
   (SELECT COALESCE(SUM(CASE WHEN is_stock_purchase = 0 THEN amount END),0) AS operating_expenses,
           COALESCE(SUM(CASE WHEN is_stock_purchase = 1 THEN amount END),0) AS stock_purchases
      FROM v_expense_ledger WHERE business_date BETWEEN p_from AND p_to) ex;
END$$
DELIMITER ;

INSERT INTO schema_migrations (version) VALUES ('010_public_and_reporting_views');
