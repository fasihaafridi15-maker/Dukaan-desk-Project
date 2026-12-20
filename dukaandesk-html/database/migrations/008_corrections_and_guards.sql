-- DukaanDesk Phase 2A | 008: corrections to 000-007 and database-level guards
-- (Migrations 000-007 are never edited; every correction lives in a new file.)
-- Convention from 008 on: NO "USE" line. migrate.sh selects the database.
-- Must be run by a MySQL admin account: it creates triggers, and when binary
-- logging is on MySQL requires SUPER (or log_bin_trust_function_creators=1) for that.

-- 1. Migration tracking: remember what each applied file looked like ------------
ALTER TABLE schema_migrations ADD COLUMN checksum CHAR(64) NULL AFTER version;

-- 2. Sequences: fix the off-by-one ---------------------------------------------
-- Old meaning: next_value (but the update returned next_value+1, skipping a number).
-- New meaning: last_number = the last number already used. Next number = last_number + 1.
ALTER TABLE sequences CHANGE next_value last_number BIGINT UNSIGNED NOT NULL;
UPDATE sequences SET last_number = 1042 WHERE name = 'order'    AND last_number = 1043;   -- Phase 1 last: DD-1042
UPDATE sequences SET last_number = 310  WHERE name = 'sale'     AND last_number = 311;    -- Phase 1 last: S-310
UPDATE sequences SET last_number = 104  WHERE name = 'purchase' AND last_number = 105;    -- Phase 1 last: PO-104

-- 3. shop_settings: the single row must exist and cannot be deleted --------------
INSERT INTO shop_settings (id, shop_name, owner_name, phone, email, address, city, opening_hours, delivery_fee, free_delivery_over)
VALUES (1, 'Al-Noor Collection', 'Imran Qureshi', '0300-2145678', 'imran@alnoorcollection.pk',
        'Shop 14, Resham Gali, Hyderabad', 'Hyderabad, Sindh', '10:00 am to 9:00 pm', 250.00, 5000.00)
ON DUPLICATE KEY UPDATE id = id;      -- never overwrites settings the owner already changed

CREATE TRIGGER trg_shop_settings_no_delete BEFORE DELETE ON shop_settings
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51010, MESSAGE_TEXT = 'The shop settings row cannot be deleted';

-- 4. Users: exactly one active owner, and only bcrypt hashes -----------------------
ALTER TABLE users
  ADD COLUMN active_owner_slot TINYINT GENERATED ALWAYS AS (IF(role = 'owner' AND is_active = 1, 1, NULL)) STORED AFTER is_active,
  ADD UNIQUE KEY uq_users_single_active_owner (active_owner_slot),
  ADD CONSTRAINT ck_users_password_hash_bcrypt
      CHECK (password_hash REGEXP '^\\$2[aby]\\$(1[0-9]|2[0-9]|3[01])\\$[./A-Za-z0-9]{53}$');   -- bcrypt, cost 10 or more

-- 5. Misc constraints ------------------------------------------------------------
ALTER TABLE suppliers ADD CONSTRAINT ck_suppliers_phone CHECK (phone REGEXP '^[0-9+() -]{7,20}$');
ALTER TABLE orders    ADD CONSTRAINT ck_orders_token    CHECK (public_token REGEXP '^[0-9a-f]{32}$');
ALTER TABLE orders    ADD CONSTRAINT ck_orders_addr     CHECK (CHAR_LENGTH(TRIM(ship_address)) >= 5 AND CHAR_LENGTH(TRIM(ship_city)) >= 2 AND CHAR_LENGTH(TRIM(ship_name)) >= 3);

-- 6. Stock ledger: a repeated restore/deduction for the same document is impossible --
ALTER TABLE inventory_movements
  ADD UNIQUE KEY uq_mov_once_per_order    (order_id,    product_id, movement_type),
  ADD UNIQUE KEY uq_mov_once_per_sale     (sale_id,     product_id, movement_type),
  ADD UNIQUE KEY uq_mov_once_per_purchase (purchase_id, product_id, movement_type);

-- 7. Expense categories: mark the one that is stock buying (not matched by name) -----
ALTER TABLE expense_categories ADD COLUMN is_stock_purchase TINYINT(1) NOT NULL DEFAULT 0 AFTER name;
UPDATE expense_categories SET is_stock_purchase = 1 WHERE name = 'Stock purchase';

-- 8. Guards: the database refuses changes that would break history ------------------
DELIMITER $$

-- Stock quantity may only change together with a matching ledger row.
CREATE TRIGGER trg_inventory_ledger_guard BEFORE UPDATE ON inventory
FOR EACH ROW
BEGIN
  DECLARE v_after INT; DECLARE v_change INT;
  IF NEW.product_id <> OLD.product_id THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51020, MESSAGE_TEXT = 'Inventory rows cannot be moved to another product';
  END IF;
  IF NEW.quantity <> OLD.quantity THEN
    SELECT quantity_after, change_qty INTO v_after, v_change
      FROM inventory_movements WHERE product_id = OLD.product_id ORDER BY id DESC LIMIT 1;
    IF v_after IS NULL OR v_after <> NEW.quantity OR (v_after - v_change) <> OLD.quantity THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51021, MESSAGE_TEXT = 'Stock can only change together with a stock movement record';
    END IF;
  END IF;
END$$

-- Every new product automatically gets an inventory row (quantity 0).
CREATE TRIGGER trg_products_create_inventory AFTER INSERT ON products
FOR EACH ROW INSERT INTO inventory (product_id, quantity) VALUES (NEW.id, 0)$$

-- Orders: approved status rules + frozen money/customer fields + never deleted.
CREATE TRIGGER trg_orders_guard BEFORE UPDATE ON orders
FOR EACH ROW
BEGIN
  IF NOT (NEW.order_number <=> OLD.order_number AND NEW.public_token <=> OLD.public_token AND NEW.customer_id <=> OLD.customer_id
          AND NEW.ship_name <=> OLD.ship_name AND NEW.ship_phone <=> OLD.ship_phone AND NEW.ship_email <=> OLD.ship_email
          AND NEW.ship_city <=> OLD.ship_city AND NEW.ship_address <=> OLD.ship_address AND NEW.payment_method <=> OLD.payment_method
          AND NEW.created_via <=> OLD.created_via AND NEW.subtotal <=> OLD.subtotal AND NEW.delivery_fee <=> OLD.delivery_fee
          AND NEW.total <=> OLD.total AND NEW.placed_at <=> OLD.placed_at) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51030, MESSAGE_TEXT = 'Order details and totals cannot be changed after the order is placed';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
       (OLD.status = 'pending'    AND NEW.status IN ('processing','cancelled')) OR
       (OLD.status = 'processing' AND NEW.status IN ('completed','cancelled'))) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51003, MESSAGE_TEXT = 'This order status change is not allowed';
  END IF;
END$$
CREATE TRIGGER trg_orders_no_delete BEFORE DELETE ON orders
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51031, MESSAGE_TEXT = 'Orders cannot be deleted; cancel them instead'$$

-- Sales: only the one-time void may change; never deleted.
CREATE TRIGGER trg_sales_guard BEFORE UPDATE ON sales
FOR EACH ROW
BEGIN
  IF NOT (NEW.sale_number <=> OLD.sale_number AND NEW.payment_method <=> OLD.payment_method AND NEW.total <=> OLD.total
          AND NEW.sold_at <=> OLD.sold_at AND NEW.recorded_by <=> OLD.recorded_by) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51040, MESSAGE_TEXT = 'A recorded sale cannot be edited; void it instead';
  END IF;
  IF OLD.voided_at IS NOT NULL THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51041, MESSAGE_TEXT = 'This sale is already voided';
  END IF;
END$$
CREATE TRIGGER trg_sales_no_delete BEFORE DELETE ON sales
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51042, MESSAGE_TEXT = 'Sales cannot be deleted; void them instead'$$

-- Purchases: immutable once recorded.
CREATE TRIGGER trg_purchases_no_update BEFORE UPDATE ON purchases
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51050, MESSAGE_TEXT = 'A recorded purchase cannot be edited'$$
CREATE TRIGGER trg_purchases_no_delete BEFORE DELETE ON purchases
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51051, MESSAGE_TEXT = 'A recorded purchase cannot be deleted'$$

-- Expenses created by a purchase: category must be the stock-purchase one, amount fixed, not deletable.
CREATE TRIGGER trg_expenses_ins_guard BEFORE INSERT ON expenses
FOR EACH ROW
BEGIN
  IF NEW.purchase_id IS NOT NULL AND (SELECT is_stock_purchase FROM expense_categories WHERE id = NEW.category_id) <> 1 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51060, MESSAGE_TEXT = 'A purchase expense must use the stock purchase category';
  END IF;
END$$
CREATE TRIGGER trg_expenses_upd_guard BEFORE UPDATE ON expenses
FOR EACH ROW
BEGIN
  IF OLD.purchase_id IS NOT NULL AND NOT (NEW.purchase_id <=> OLD.purchase_id AND NEW.amount <=> OLD.amount AND NEW.category_id <=> OLD.category_id) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51061, MESSAGE_TEXT = 'An expense created by a purchase cannot change its amount, category or link';
  END IF;
  IF OLD.purchase_id IS NULL AND NEW.purchase_id IS NOT NULL THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51062, MESSAGE_TEXT = 'An expense cannot be linked to a purchase afterwards';
  END IF;
END$$
CREATE TRIGGER trg_expenses_del_guard BEFORE DELETE ON expenses
FOR EACH ROW
BEGIN
  IF OLD.purchase_id IS NOT NULL THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51063, MESSAGE_TEXT = 'An expense created by a purchase cannot be deleted';
  END IF;
END$$
DELIMITER ;

-- Append-only tables (history that must not be rewritten).
DELIMITER $$
CREATE TRIGGER trg_order_items_no_update BEFORE UPDATE ON order_items FOR EACH ROW SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51070, MESSAGE_TEXT = 'Order items are read-only history'$$
CREATE TRIGGER trg_order_items_no_delete BEFORE DELETE ON order_items FOR EACH ROW SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51070, MESSAGE_TEXT = 'Order items are read-only history'$$
CREATE TRIGGER trg_sale_items_no_update  BEFORE UPDATE ON sale_items  FOR EACH ROW SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51071, MESSAGE_TEXT = 'Sale items are read-only history'$$
CREATE TRIGGER trg_sale_items_no_delete  BEFORE DELETE ON sale_items  FOR EACH ROW SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51071, MESSAGE_TEXT = 'Sale items are read-only history'$$
CREATE TRIGGER trg_purchase_items_no_update BEFORE UPDATE ON purchase_items FOR EACH ROW SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51072, MESSAGE_TEXT = 'Purchase items are read-only history'$$
CREATE TRIGGER trg_purchase_items_no_delete BEFORE DELETE ON purchase_items FOR EACH ROW SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51072, MESSAGE_TEXT = 'Purchase items are read-only history'$$
CREATE TRIGGER trg_movements_no_update BEFORE UPDATE ON inventory_movements FOR EACH ROW SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51073, MESSAGE_TEXT = 'The stock ledger is append-only'$$
CREATE TRIGGER trg_movements_no_delete BEFORE DELETE ON inventory_movements FOR EACH ROW SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51073, MESSAGE_TEXT = 'The stock ledger is append-only'$$
CREATE TRIGGER trg_osh_no_update BEFORE UPDATE ON order_status_history FOR EACH ROW SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51074, MESSAGE_TEXT = 'Order history is append-only'$$
CREATE TRIGGER trg_osh_no_delete BEFORE DELETE ON order_status_history FOR EACH ROW SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51074, MESSAGE_TEXT = 'Order history is append-only'$$
CREATE TRIGGER trg_audit_no_update BEFORE UPDATE ON audit_logs FOR EACH ROW SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51075, MESSAGE_TEXT = 'The audit log is append-only'$$
CREATE TRIGGER trg_audit_no_delete BEFORE DELETE ON audit_logs FOR EACH ROW SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51075, MESSAGE_TEXT = 'The audit log is append-only'$$
DELIMITER ;

INSERT INTO schema_migrations (version) VALUES ('008_corrections_and_guards');
