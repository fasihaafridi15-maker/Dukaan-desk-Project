-- DukaanDesk Phase 2A | 009: stored procedures = the ONLY supported write path for
-- orders, cancellations, sales, voids, purchases, stock changes and login counters.
-- Each procedure runs in one transaction, validates its own input, calculates all
-- prices/totals from the database (never from the caller) and locks stock rows.
--
-- ERROR CODES the backend should map to HTTP responses (SQLSTATE 45000, MYSQL_ERRNO):
--   51001 invalid input            -> 400      51004 not enough stock        -> 409
--   51002 not found                -> 404      51005 product unavailable     -> 409
--   51003 status change not allowed-> 409      51006 server setup problem    -> 500
--   51007 supplier unavailable     -> 409      51041 sale already voided     -> 409
-- Callers must NOT have an open transaction (each procedure starts its own).
-- Procedures run with their creator's rights (SQL SECURITY DEFINER), which is how a
-- limited MySQL account can place an order without any access to the tables.

DELIMITER $$

-- ---- internal helpers (not granted to application accounts) -----------------------
CREATE PROCEDURE sp_next_sequence(IN p_name VARCHAR(30), OUT p_value BIGINT UNSIGNED)
BEGIN
  UPDATE sequences SET last_number = LAST_INSERT_ID(last_number + 1) WHERE name = p_name;
  IF ROW_COUNT() = 0 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51006, MESSAGE_TEXT = 'Number sequence is not configured';
  END IF;
  SET p_value = LAST_INSERT_ID();
END$$

CREATE PROCEDURE sp_new_lines_table()
BEGIN
  DROP TEMPORARY TABLE IF EXISTS tmp_lines;
  CREATE TEMPORARY TABLE tmp_lines (
    product_id INT UNSIGNED NOT NULL PRIMARY KEY,
    qty        INT UNSIGNED NOT NULL,
    unit_cost  DECIMAL(10,2) NULL
  );
END$$

-- Reads [{"product_id":1,"quantity":2,"unit_cost":150.00}, ...] into tmp_lines.
-- Duplicate products are merged for orders/sales, and refused for purchases.
CREATE PROCEDURE sp_load_lines(IN p_items JSON, IN p_purchase TINYINT)
BEGIN
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    DROP TEMPORARY TABLE IF EXISTS tmp_lines;
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51001, MESSAGE_TEXT = 'Invalid item list';
  END;
  IF p_items IS NULL OR JSON_TYPE(p_items) <> 'ARRAY' OR JSON_LENGTH(p_items) < 1 OR JSON_LENGTH(p_items) > 50 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51001, MESSAGE_TEXT = 'Invalid item list';
  END IF;
  CALL sp_new_lines_table();
  IF p_purchase = 1 THEN
    INSERT INTO tmp_lines (product_id, qty, unit_cost)
      SELECT product_id, quantity, unit_cost FROM JSON_TABLE(p_items, '$[*]' COLUMNS (
        product_id INT UNSIGNED PATH '$.product_id' ERROR ON EMPTY ERROR ON ERROR,
        quantity   INT UNSIGNED PATH '$.quantity'   ERROR ON EMPTY ERROR ON ERROR,
        unit_cost  DECIMAL(10,2) PATH '$.unit_cost' ERROR ON EMPTY ERROR ON ERROR)) jt;
  ELSE
    INSERT INTO tmp_lines (product_id, qty)
      SELECT product_id, SUM(quantity) FROM JSON_TABLE(p_items, '$[*]' COLUMNS (
        product_id INT UNSIGNED PATH '$.product_id' ERROR ON EMPTY ERROR ON ERROR,
        quantity   INT UNSIGNED PATH '$.quantity'   ERROR ON EMPTY ERROR ON ERROR)) jt
      GROUP BY product_id;
  END IF;
  IF EXISTS (SELECT 1 FROM tmp_lines WHERE qty < 1 OR qty > 100000 OR (p_purchase = 1 AND (unit_cost IS NULL OR unit_cost < 0))) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51001, MESSAGE_TEXT = 'Invalid item list';
  END IF;
END$$

-- Locks the stock rows of tmp_lines in a fixed (product id) order to avoid deadlocks.
CREATE PROCEDURE sp_lock_lines()
BEGIN
  DECLARE v_pid INT UNSIGNED; DECLARE v_done TINYINT DEFAULT 0;
  DECLARE cur CURSOR FOR
    SELECT i.product_id FROM tmp_lines t STRAIGHT_JOIN inventory i ON i.product_id = t.product_id ORDER BY t.product_id FOR UPDATE;
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_done = 1;
  OPEN cur;
  lp: LOOP
    FETCH cur INTO v_pid;
    IF v_done = 1 THEN LEAVE lp; END IF;
  END LOOP;
  CLOSE cur;
END$$

-- Writes one stock movement per tmp_lines row and applies it. sign = -1 (take stock) or +1 (add stock).
CREATE PROCEDURE sp_apply_lines(IN p_type VARCHAR(20), IN p_sign INT, IN p_order BIGINT UNSIGNED, IN p_sale BIGINT UNSIGNED,
                                IN p_purchase BIGINT UNSIGNED, IN p_user BIGINT UNSIGNED)
BEGIN
  INSERT INTO inventory_movements (product_id, movement_type, change_qty, quantity_after, order_id, sale_id, purchase_id, created_by)
    SELECT t.product_id, p_type, p_sign * CAST(t.qty AS SIGNED), i.quantity + p_sign * CAST(t.qty AS SIGNED), p_order, p_sale, p_purchase, p_user
    FROM tmp_lines t JOIN inventory i ON i.product_id = t.product_id;
  UPDATE inventory i JOIN tmp_lines t ON t.product_id = i.product_id SET i.quantity = i.quantity + p_sign * CAST(t.qty AS SIGNED);   -- CAST: unsigned qty would otherwise make the sum unsigned
END$$

-- ---- ORDERS ----------------------------------------------------------------------
CREATE PROCEDURE sp_place_order_core(IN p_name VARCHAR(100), IN p_phone VARCHAR(20), IN p_email VARCHAR(254), IN p_city VARCHAR(60),
    IN p_address VARCHAR(255), IN p_items JSON, IN p_via VARCHAR(10), IN p_user BIGINT UNSIGNED)
BEGIN
  DECLARE v_cust BIGINT UNSIGNED; DECLARE v_seq BIGINT UNSIGNED; DECLARE v_order BIGINT UNSIGNED;
  DECLARE v_subtotal DECIMAL(12,2); DECLARE v_fee DECIMAL(10,2); DECLARE v_set_fee DECIMAL(10,2); DECLARE v_free DECIMAL(10,2);
  DECLARE v_token CHAR(32); DECLARE v_number VARCHAR(20); DECLARE v_bad INT; DECLARE v_short INT;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK; DROP TEMPORARY TABLE IF EXISTS tmp_lines; RESIGNAL;
  END;
  SET p_name = TRIM(p_name), p_phone = TRIM(p_phone), p_city = TRIM(p_city), p_address = TRIM(p_address), p_email = NULLIF(TRIM(p_email), '');
  IF p_name IS NULL OR CHAR_LENGTH(p_name) < 3 OR p_phone IS NULL OR p_phone NOT REGEXP '^03[0-9]{9}$'
     OR p_city IS NULL OR CHAR_LENGTH(p_city) < 2 OR p_address IS NULL OR CHAR_LENGTH(p_address) < 5
     OR (p_email IS NOT NULL AND p_email NOT REGEXP '^[^@ ]+@[^@ ]+[.][^@ ]+$') THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51001, MESSAGE_TEXT = 'Invalid customer details';
  END IF;
  CALL sp_load_lines(p_items, 0);
  START TRANSACTION;
  CALL sp_lock_lines();
  SELECT COUNT(*) INTO v_bad FROM tmp_lines t LEFT JOIN products p ON p.id = t.product_id WHERE p.id IS NULL OR p.status <> 'active';
  IF v_bad > 0 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51005, MESSAGE_TEXT = 'One or more products are not available';
  END IF;
  SELECT COUNT(*) INTO v_short FROM tmp_lines t JOIN inventory i ON i.product_id = t.product_id WHERE i.quantity < t.qty;
  IF v_short > 0 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51004, MESSAGE_TEXT = 'Not enough stock for one or more items';
  END IF;
  SELECT SUM(t.qty * p.price) INTO v_subtotal FROM tmp_lines t JOIN products p ON p.id = t.product_id;
  SELECT delivery_fee, free_delivery_over INTO v_set_fee, v_free FROM shop_settings WHERE id = 1;
  IF v_set_fee IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51006, MESSAGE_TEXT = 'Shop settings are missing';
  END IF;
  SET v_fee = IF(v_subtotal >= v_free, 0, v_set_fee);      -- same rule as Phase 1: free at or above the limit
  INSERT INTO customers (name, phone, email, city, address, source)
    VALUES (p_name, p_phone, p_email, p_city, p_address, IF(p_via = 'owner', 'owner', 'storefront'))
    ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);       -- find-or-create by phone; never overwrites a saved customer
  SET v_cust = LAST_INSERT_ID();
  CALL sp_next_sequence('order', v_seq);
  SET v_number = CONCAT('DD-', v_seq), v_token = LOWER(HEX(RANDOM_BYTES(16)));
  INSERT INTO orders (order_number, public_token, customer_id, ship_name, ship_phone, ship_email, ship_city, ship_address,
                      status, created_via, subtotal, delivery_fee, total, placed_at)
    VALUES (v_number, v_token, v_cust, p_name, p_phone, p_email, p_city, p_address,
            'pending', IF(p_via = 'owner', 'owner', 'storefront'), v_subtotal, v_fee, v_subtotal + v_fee, UTC_TIMESTAMP());
  SET v_order = LAST_INSERT_ID();
  INSERT INTO order_items (order_id, product_id, product_sku, product_name, quantity, unit_price, unit_cost)
    SELECT v_order, p.id, p.sku, p.name, t.qty, p.price, p.cost FROM tmp_lines t JOIN products p ON p.id = t.product_id;
  CALL sp_apply_lines('order', -1, v_order, NULL, NULL, p_user);
  INSERT INTO order_status_history (order_id, from_status, to_status, changed_by) VALUES (v_order, NULL, 'pending', p_user);
  COMMIT;
  DROP TEMPORARY TABLE IF EXISTS tmp_lines;
  SELECT v_number AS order_number, v_token AS public_token, v_subtotal AS subtotal, v_fee AS delivery_fee, v_subtotal + v_fee AS total;
END$$

-- Public checkout. Always "storefront", never tied to a user.
CREATE PROCEDURE sp_place_order(IN p_name VARCHAR(100), IN p_phone VARCHAR(20), IN p_email VARCHAR(254), IN p_city VARCHAR(60),
    IN p_address VARCHAR(255), IN p_items JSON)
BEGIN
  CALL sp_place_order_core(p_name, p_phone, p_email, p_city, p_address, p_items, 'storefront', NULL);
END$$

-- Owner "Create order" screen.
CREATE PROCEDURE sp_owner_place_order(IN p_name VARCHAR(100), IN p_phone VARCHAR(20), IN p_email VARCHAR(254), IN p_city VARCHAR(60),
    IN p_address VARCHAR(255), IN p_items JSON, IN p_user BIGINT UNSIGNED)
BEGIN
  CALL sp_place_order_core(p_name, p_phone, p_email, p_city, p_address, p_items, 'owner', p_user);
END$$

-- Approved rules: pending -> processing -> completed ; pending|processing -> cancelled. Completed and cancelled are final.
-- Cancelling puts the stock back exactly once (the row lock + status check + unique ledger key all prevent a second restore).
CREATE PROCEDURE sp_change_order_status(IN p_order BIGINT UNSIGNED, IN p_new VARCHAR(20), IN p_user BIGINT UNSIGNED, IN p_note VARCHAR(255))
BEGIN
  DECLARE v_old VARCHAR(20); DECLARE v_number VARCHAR(20);
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK; DROP TEMPORARY TABLE IF EXISTS tmp_lines; RESIGNAL;
  END;
  IF p_new IS NULL OR p_new NOT IN ('processing','completed','cancelled') THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51001, MESSAGE_TEXT = 'Invalid status';
  END IF;
  SET p_note = NULLIF(TRIM(p_note), '');
  START TRANSACTION;
  SELECT status, order_number INTO v_old, v_number FROM orders WHERE id = p_order FOR UPDATE;
  IF v_old IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51002, MESSAGE_TEXT = 'Order not found';
  END IF;
  IF NOT ((v_old = 'pending' AND p_new IN ('processing','cancelled')) OR (v_old = 'processing' AND p_new IN ('completed','cancelled'))) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51003, MESSAGE_TEXT = 'This order status change is not allowed';
  END IF;
  IF p_new = 'cancelled' THEN
    CALL sp_new_lines_table();
    INSERT INTO tmp_lines (product_id, qty) SELECT product_id, quantity FROM order_items WHERE order_id = p_order;
    CALL sp_lock_lines();
    CALL sp_apply_lines('order_cancel', 1, p_order, NULL, NULL, p_user);
    UPDATE orders SET status = 'cancelled', cancelled_at = UTC_TIMESTAMP(), cancel_reason = p_note WHERE id = p_order;
  ELSEIF p_new = 'completed' THEN
    UPDATE orders SET status = 'completed', completed_at = UTC_TIMESTAMP() WHERE id = p_order;
  ELSE
    UPDATE orders SET status = 'processing' WHERE id = p_order;
  END IF;
  INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, note) VALUES (p_order, v_old, p_new, p_user, p_note);
  COMMIT;
  DROP TEMPORARY TABLE IF EXISTS tmp_lines;
  SELECT v_number AS order_number, p_new AS status;
END$$

-- Public confirmation page: a buyer sees ONLY the order whose secret token they hold.
-- A wrong or malformed token simply returns no rows (no hint whether an order exists).
CREATE PROCEDURE sp_get_order_by_token(IN p_token VARCHAR(64))
BEGIN
  SELECT order_number, status, placed_at, ship_name, ship_city, ship_address, ship_phone, subtotal, delivery_fee, total, payment_method
    FROM orders WHERE public_token = p_token AND p_token REGEXP '^[0-9a-f]{32}$';
  SELECT oi.product_name, oi.product_sku, oi.quantity, oi.unit_price, oi.line_total
    FROM order_items oi JOIN orders o ON o.id = oi.order_id
    WHERE o.public_token = p_token AND p_token REGEXP '^[0-9a-f]{32}$' ORDER BY oi.id;
END$$

-- ---- WALK-IN SALES -----------------------------------------------------------------
CREATE PROCEDURE sp_record_sale(IN p_method VARCHAR(20), IN p_items JSON, IN p_sold_at DATETIME, IN p_user BIGINT UNSIGNED)
BEGIN
  DECLARE v_sale BIGINT UNSIGNED; DECLARE v_seq BIGINT UNSIGNED; DECLARE v_total DECIMAL(12,2); DECLARE v_number VARCHAR(20);
  DECLARE v_bad INT; DECLARE v_short INT;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK; DROP TEMPORARY TABLE IF EXISTS tmp_lines; RESIGNAL;
  END;
  IF p_method IS NULL OR p_method NOT IN ('cash','easypaisa','jazzcash','bank_transfer') THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51001, MESSAGE_TEXT = 'Invalid payment method';
  END IF;
  SET p_sold_at = COALESCE(p_sold_at, UTC_TIMESTAMP());
  IF p_sold_at > DATE_ADD(UTC_TIMESTAMP(), INTERVAL 5 MINUTE) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51001, MESSAGE_TEXT = 'A sale cannot be dated in the future';
  END IF;
  CALL sp_load_lines(p_items, 0);
  START TRANSACTION;
  CALL sp_lock_lines();
  SELECT COUNT(*) INTO v_bad FROM tmp_lines t LEFT JOIN products p ON p.id = t.product_id WHERE p.id IS NULL OR p.status <> 'active';
  IF v_bad > 0 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51005, MESSAGE_TEXT = 'One or more products are not available';
  END IF;
  SELECT COUNT(*) INTO v_short FROM tmp_lines t JOIN inventory i ON i.product_id = t.product_id WHERE i.quantity < t.qty;
  IF v_short > 0 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51004, MESSAGE_TEXT = 'Not enough stock for one or more items';
  END IF;
  SELECT SUM(t.qty * p.price) INTO v_total FROM tmp_lines t JOIN products p ON p.id = t.product_id;
  CALL sp_next_sequence('sale', v_seq);
  SET v_number = CONCAT('S-', v_seq);
  INSERT INTO sales (sale_number, payment_method, total, sold_at, recorded_by) VALUES (v_number, p_method, v_total, p_sold_at, p_user);
  SET v_sale = LAST_INSERT_ID();
  INSERT INTO sale_items (sale_id, product_id, product_sku, product_name, quantity, unit_price, unit_cost)
    SELECT v_sale, p.id, p.sku, p.name, t.qty, p.price, p.cost FROM tmp_lines t JOIN products p ON p.id = t.product_id;
  CALL sp_apply_lines('sale', -1, NULL, v_sale, NULL, p_user);
  COMMIT;
  DROP TEMPORARY TABLE IF EXISTS tmp_lines;
  SELECT v_number AS sale_number, v_total AS total;
END$$

-- Void = keep the sale on record, mark it void, return its stock exactly once.
CREATE PROCEDURE sp_void_sale(IN p_sale BIGINT UNSIGNED, IN p_user BIGINT UNSIGNED, IN p_reason VARCHAR(255))
BEGIN
  DECLARE v_voided DATETIME; DECLARE v_number VARCHAR(20); DECLARE v_found INT DEFAULT 0;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK; DROP TEMPORARY TABLE IF EXISTS tmp_lines; RESIGNAL;
  END;
  SET p_reason = TRIM(p_reason);
  IF p_reason IS NULL OR CHAR_LENGTH(p_reason) < 3 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51001, MESSAGE_TEXT = 'A reason is required to void a sale';
  END IF;
  START TRANSACTION;
  SELECT COUNT(*), MAX(voided_at), MAX(sale_number) INTO v_found, v_voided, v_number FROM sales WHERE id = p_sale FOR UPDATE;
  IF v_found = 0 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51002, MESSAGE_TEXT = 'Sale not found';
  END IF;
  IF v_voided IS NOT NULL THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51041, MESSAGE_TEXT = 'This sale is already voided';
  END IF;
  CALL sp_new_lines_table();
  INSERT INTO tmp_lines (product_id, qty) SELECT product_id, quantity FROM sale_items WHERE sale_id = p_sale;
  CALL sp_lock_lines();
  CALL sp_apply_lines('sale_void', 1, NULL, p_sale, NULL, p_user);
  UPDATE sales SET voided_at = UTC_TIMESTAMP(), void_reason = p_reason WHERE id = p_sale;
  COMMIT;
  DROP TEMPORARY TABLE IF EXISTS tmp_lines;
  SELECT v_number AS sale_number, 'voided' AS status;
END$$

-- ---- SUPPLIER PURCHASES ------------------------------------------------------------
-- items: [{"product_id":1,"quantity":10,"unit_cost":450.00}]. Adds stock and creates the linked
-- "Stock purchase" expense in the same transaction, so the two can never disagree.
CREATE PROCEDURE sp_receive_purchase(IN p_supplier INT UNSIGNED, IN p_date DATE, IN p_items JSON, IN p_user BIGINT UNSIGNED)
BEGIN
  DECLARE v_purchase BIGINT UNSIGNED; DECLARE v_seq BIGINT UNSIGNED; DECLARE v_total DECIMAL(12,2); DECLARE v_number VARCHAR(20);
  DECLARE v_sname VARCHAR(150); DECLARE v_active TINYINT; DECLARE v_cat SMALLINT UNSIGNED; DECLARE v_bad INT;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK; DROP TEMPORARY TABLE IF EXISTS tmp_lines; RESIGNAL;
  END;
  IF p_date IS NULL OR p_date > DATE_ADD(UTC_DATE(), INTERVAL 1 DAY) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51001, MESSAGE_TEXT = 'Invalid purchase date';
  END IF;
  CALL sp_load_lines(p_items, 1);
  START TRANSACTION;
  SELECT name, is_active INTO v_sname, v_active FROM suppliers WHERE id = p_supplier FOR UPDATE;
  IF v_sname IS NULL OR v_active <> 1 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51007, MESSAGE_TEXT = 'Supplier not found or inactive';
  END IF;
  CALL sp_lock_lines();
  SELECT COUNT(*) INTO v_bad FROM tmp_lines t LEFT JOIN products p ON p.id = t.product_id WHERE p.id IS NULL OR p.status = 'archived';
  IF v_bad > 0 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51005, MESSAGE_TEXT = 'One or more products are not available';
  END IF;
  SELECT SUM(qty * unit_cost) INTO v_total FROM tmp_lines;
  IF v_total IS NULL OR v_total <= 0 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51001, MESSAGE_TEXT = 'Purchase total must be more than zero';
  END IF;
  SELECT MIN(id) INTO v_cat FROM expense_categories WHERE is_stock_purchase = 1 AND is_active = 1;
  IF v_cat IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51006, MESSAGE_TEXT = 'Stock purchase expense category is missing';
  END IF;
  CALL sp_next_sequence('purchase', v_seq);
  SET v_number = CONCAT('PO-', v_seq);
  INSERT INTO purchases (po_number, supplier_id, purchase_date, status, total, recorded_by) VALUES (v_number, p_supplier, p_date, 'received', v_total, p_user);
  SET v_purchase = LAST_INSERT_ID();
  INSERT INTO purchase_items (purchase_id, product_id, quantity, unit_cost) SELECT v_purchase, product_id, qty, unit_cost FROM tmp_lines;
  CALL sp_apply_lines('purchase', 1, NULL, NULL, v_purchase, p_user);
  INSERT INTO expenses (expense_date, category_id, amount, description, purchase_id, created_by)
    VALUES (p_date, v_cat, v_total, LEFT(CONCAT(v_number, ' - ', v_sname), 255), v_purchase, p_user);
  COMMIT;
  DROP TEMPORARY TABLE IF EXISTS tmp_lines;
  SELECT v_number AS po_number, v_total AS total;
END$$

-- ---- MANUAL STOCK CHANGES ------------------------------------------------------------
CREATE PROCEDURE sp_adjust_stock(IN p_product INT UNSIGNED, IN p_delta INT, IN p_reason VARCHAR(255), IN p_user BIGINT UNSIGNED)
BEGIN
  DECLARE v_qty INT; DECLARE v_new INT;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK; RESIGNAL;
  END;
  SET p_reason = TRIM(p_reason);
  IF p_delta IS NULL OR p_delta = 0 OR ABS(p_delta) > 1000000 OR p_reason IS NULL OR CHAR_LENGTH(p_reason) < 3 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51001, MESSAGE_TEXT = 'A non-zero change and a reason are required';
  END IF;
  START TRANSACTION;
  SELECT quantity INTO v_qty FROM inventory WHERE product_id = p_product FOR UPDATE;
  IF v_qty IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51002, MESSAGE_TEXT = 'Product not found';
  END IF;
  SET v_new = v_qty + p_delta;
  IF v_new < 0 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51004, MESSAGE_TEXT = 'Stock cannot go below zero';
  END IF;
  INSERT INTO inventory_movements (product_id, movement_type, change_qty, quantity_after, reason, created_by)
    VALUES (p_product, 'adjustment', p_delta, v_new, p_reason, p_user);
  UPDATE inventory SET quantity = v_new WHERE product_id = p_product;
  COMMIT;
  SELECT p_product AS product_id, v_new AS quantity;
END$$

-- "I counted N on the shelf": sets the stock to an absolute number.
CREATE PROCEDURE sp_set_stock(IN p_product INT UNSIGNED, IN p_new INT, IN p_reason VARCHAR(255), IN p_user BIGINT UNSIGNED)
BEGIN
  DECLARE v_qty INT;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK; RESIGNAL;
  END;
  SET p_reason = TRIM(p_reason);
  IF p_new IS NULL OR p_new < 0 OR p_new > 10000000 OR p_reason IS NULL OR CHAR_LENGTH(p_reason) < 3 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51001, MESSAGE_TEXT = 'A valid stock count and a reason are required';
  END IF;
  START TRANSACTION;
  SELECT quantity INTO v_qty FROM inventory WHERE product_id = p_product FOR UPDATE;
  IF v_qty IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51002, MESSAGE_TEXT = 'Product not found';
  END IF;
  IF p_new = v_qty THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51001, MESSAGE_TEXT = 'Stock is already at that number';
  END IF;
  INSERT INTO inventory_movements (product_id, movement_type, change_qty, quantity_after, reason, created_by)
    VALUES (p_product, 'adjustment', p_new - v_qty, p_new, p_reason, p_user);
  UPDATE inventory SET quantity = p_new WHERE product_id = p_product;
  COMMIT;
  SELECT p_product AS product_id, p_new AS quantity;
END$$

-- ---- OWNER LOGIN SUPPORT ---------------------------------------------------------------
-- Atomic lockout counter. The app still does IP rate limiting; this protects the account.
CREATE PROCEDURE sp_login_failed(IN p_user BIGINT UNSIGNED, IN p_max_attempts INT, IN p_lock_minutes INT)
BEGIN
  IF p_max_attempts < 1 OR p_lock_minutes < 1 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51001, MESSAGE_TEXT = 'Invalid lockout settings';
  END IF;
  -- MySQL evaluates SET items left to right: locked_until sees the count BEFORE this failure is added.
  UPDATE users SET locked_until = IF(failed_login_attempts + 1 >= p_max_attempts, DATE_ADD(UTC_TIMESTAMP(), INTERVAL p_lock_minutes MINUTE), locked_until),
                   failed_login_attempts = failed_login_attempts + 1
   WHERE id = p_user;
END$$
CREATE PROCEDURE sp_login_succeeded(IN p_user BIGINT UNSIGNED)
BEGIN
  UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = UTC_TIMESTAMP() WHERE id = p_user;
END$$

-- One-time setup of the single owner. Run ONLY by the setup script with an admin account.
-- It accepts a bcrypt hash (checked by a table CHECK), never a plain password.
CREATE PROCEDURE sp_create_owner(IN p_email VARCHAR(254), IN p_hash VARCHAR(255), IN p_name VARCHAR(100))
BEGIN
  DECLARE v_id BIGINT UNSIGNED;
  INSERT INTO users (email, password_hash, display_name, role, is_active, password_changed_at)
    VALUES (LOWER(TRIM(p_email)), p_hash, TRIM(p_name), 'owner', 1, UTC_TIMESTAMP());
  SET v_id = LAST_INSERT_ID();
  INSERT INTO audit_logs (user_id, action, entity_type, entity_id) VALUES (v_id, 'owner.setup', 'user', v_id);
  SELECT v_id AS user_id;
END$$

DELIMITER ;

INSERT INTO schema_migrations (version) VALUES ('009_business_procedures');
