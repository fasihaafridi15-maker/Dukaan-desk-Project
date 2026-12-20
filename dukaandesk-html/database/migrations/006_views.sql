-- DukaanDesk Phase 2A | 006: read-only views used by reports
USE dukaandesk;

CREATE OR REPLACE VIEW v_low_stock AS
SELECT p.id AS product_id, p.sku, p.name, c.name AS category,
       i.quantity, i.reorder_level,
       CASE WHEN i.quantity = 0 THEN 'out' ELSE 'low' END AS level
FROM products p
JOIN inventory i  ON i.product_id = p.id
JOIN categories c ON c.id = p.category_id
WHERE p.status = 'active' AND i.quantity <= i.reorder_level;

-- One row per money-in transaction, online + walk-in, cancelled/voided excluded.
-- items_revenue excludes delivery fees (matches the Phase 1 dashboard); cogs uses cost snapshots.
CREATE OR REPLACE VIEW v_sales_ledger AS
SELECT 'online' AS channel, o.id AS ref_id, o.order_number AS ref_number, o.placed_at AS occurred_at,
       o.status AS status, o.subtotal AS items_revenue, o.delivery_fee AS delivery_fee,
       COALESCE(x.cogs,0) AS cogs
FROM orders o
LEFT JOIN (SELECT order_id, SUM(quantity*unit_cost) AS cogs FROM order_items GROUP BY order_id) x ON x.order_id = o.id
WHERE o.status <> 'cancelled'
UNION ALL
SELECT 'walk_in', s.id, s.sale_number, s.sold_at, 'completed', s.total, 0.00, COALESCE(y.cogs,0)
FROM sales s
LEFT JOIN (SELECT sale_id, SUM(quantity*unit_cost) AS cogs FROM sale_items GROUP BY sale_id) y ON y.sale_id = s.id
WHERE s.voided_at IS NULL;

INSERT INTO schema_migrations (version) VALUES ('006_views');
