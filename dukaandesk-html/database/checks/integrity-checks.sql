-- Read-only health checks. Every query should return ZERO rows on a healthy database.
--   mysql -u root -p dukaandesk < checks/integrity-checks.sql
-- (Safe to run on the real database: it only reads. Add --database=NAME to check another one.)
SELECT 'shop settings row is missing' AS problem WHERE (SELECT COUNT(*) FROM shop_settings) <> 1;

SELECT 'stock differs from the sum of its ledger' AS problem, i.product_id, i.quantity,
       (SELECT COALESCE(SUM(m.change_qty),0) FROM inventory_movements m WHERE m.product_id=i.product_id) AS ledger_sum
FROM inventory i
WHERE i.quantity <> (SELECT COALESCE(SUM(m.change_qty),0) FROM inventory_movements m WHERE m.product_id=i.product_id)
  AND EXISTS (SELECT 1 FROM inventory_movements m WHERE m.product_id=i.product_id);   -- products seeded without any ledger are ignored

SELECT 'ledger row quantity_after does not match running total' AS problem, x.id, x.product_id
FROM (SELECT id, product_id, quantity_after, SUM(change_qty) OVER (PARTITION BY product_id ORDER BY id) AS run FROM inventory_movements) x
WHERE x.quantity_after <> x.run;

SELECT 'product without inventory row' AS problem, p.sku FROM products p LEFT JOIN inventory i ON i.product_id=p.id WHERE i.product_id IS NULL;

SELECT 'order subtotal differs from its items' AS problem, o.order_number, o.subtotal, s.items
FROM orders o JOIN (SELECT order_id, SUM(line_total) items FROM order_items GROUP BY order_id) s ON s.order_id=o.id WHERE o.subtotal <> s.items;
SELECT 'order has no items' AS problem, o.order_number FROM orders o LEFT JOIN order_items i ON i.order_id=o.id WHERE i.id IS NULL;
SELECT 'cancelled order without stock restore' AS problem, o.order_number FROM orders o
WHERE o.status='cancelled' AND EXISTS (SELECT 1 FROM inventory_movements m WHERE m.order_id=o.id AND m.movement_type='order')
  AND NOT EXISTS (SELECT 1 FROM inventory_movements m WHERE m.order_id=o.id AND m.movement_type='order_cancel');
SELECT 'order restored more than it took' AS problem, o.order_number FROM orders o
WHERE (SELECT COALESCE(SUM(change_qty),0) FROM inventory_movements m WHERE m.order_id=o.id) > 0;

SELECT 'sale total differs from its items' AS problem, s.sale_number, s.total, x.items
FROM sales s JOIN (SELECT sale_id, SUM(line_total) items FROM sale_items GROUP BY sale_id) x ON x.sale_id=s.id WHERE s.total <> x.items;
SELECT 'voided sale without stock restore' AS problem, s.sale_number FROM sales s
WHERE s.voided_at IS NOT NULL AND EXISTS (SELECT 1 FROM inventory_movements m WHERE m.sale_id=s.id AND m.movement_type='sale')
  AND NOT EXISTS (SELECT 1 FROM inventory_movements m WHERE m.sale_id=s.id AND m.movement_type='sale_void');
SELECT 'live sale restored stock' AS problem, s.sale_number FROM sales s
WHERE s.voided_at IS NULL AND EXISTS (SELECT 1 FROM inventory_movements m WHERE m.sale_id=s.id AND m.movement_type='sale_void');

SELECT 'purchase total differs from its items' AS problem, p.po_number, p.total, x.items
FROM purchases p JOIN (SELECT purchase_id, SUM(line_total) items FROM purchase_items GROUP BY purchase_id) x ON x.purchase_id=p.id WHERE p.total <> x.items;
SELECT 'purchase without its linked expense' AS problem, p.po_number FROM purchases p LEFT JOIN expenses e ON e.purchase_id=p.id WHERE e.id IS NULL;
SELECT 'purchase expense differs from purchase total' AS problem, p.po_number, p.total, e.amount FROM purchases p JOIN expenses e ON e.purchase_id=p.id WHERE e.amount <> p.total;

SELECT 'sequence behind the highest issued number' AS problem, 'order' AS name FROM sequences s
WHERE s.name='order' AND s.last_number < COALESCE((SELECT MAX(CAST(SUBSTRING(order_number,4) AS UNSIGNED)) FROM orders),0);
SELECT 'more than one active owner' AS problem WHERE (SELECT COUNT(*) FROM users WHERE role='owner' AND is_active=1) > 1;
