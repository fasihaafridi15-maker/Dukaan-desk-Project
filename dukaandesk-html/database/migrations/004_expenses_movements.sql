-- DukaanDesk Phase 2A | 004: expenses and the stock movement ledger
USE dukaandesk;

CREATE TABLE expenses (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  expense_date DATE          NOT NULL,                      -- the day the owner says it happened
  category_id SMALLINT UNSIGNED NOT NULL,
  amount      DECIMAL(12,2)  NOT NULL,
  description VARCHAR(255)   NOT NULL,
  purchase_id BIGINT UNSIGNED NULL,                         -- set when auto-created by a supplier purchase
  created_by  BIGINT UNSIGNED NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_expenses_purchase (purchase_id),            -- one expense per purchase
  KEY ix_expenses_date (expense_date),
  KEY ix_expenses_category_date (category_id, expense_date),
  CONSTRAINT fk_expenses_category FOREIGN KEY (category_id) REFERENCES expense_categories (id) ON DELETE RESTRICT,
  CONSTRAINT fk_expenses_purchase FOREIGN KEY (purchase_id) REFERENCES purchases (id)         ON DELETE RESTRICT,
  CONSTRAINT fk_expenses_user     FOREIGN KEY (created_by)  REFERENCES users (id)             ON DELETE SET NULL,
  CONSTRAINT ck_expenses_amount CHECK (amount > 0),
  CONSTRAINT ck_expenses_desc   CHECK (CHAR_LENGTH(TRIM(description)) >= 2)
) ENGINE=InnoDB;

-- Append-only ledger. inventory.quantity must always equal the latest quantity_after
-- (checked by database/checks/integrity-checks.sql).
CREATE TABLE inventory_movements (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id     INT UNSIGNED NOT NULL,
  movement_type  ENUM('opening','purchase','order','order_cancel','sale','sale_void','adjustment') NOT NULL,
  change_qty     INT NOT NULL,
  quantity_after INT NOT NULL,
  reason         VARCHAR(255) NULL,
  order_id       BIGINT UNSIGNED NULL,
  sale_id        BIGINT UNSIGNED NULL,
  purchase_id    BIGINT UNSIGNED NULL,
  created_by     BIGINT UNSIGNED NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_mov_product_time (product_id, created_at),
  KEY ix_mov_type (movement_type),
  KEY ix_mov_order (order_id),
  KEY ix_mov_sale (sale_id),
  KEY ix_mov_purchase (purchase_id),
  CONSTRAINT fk_mov_product  FOREIGN KEY (product_id)  REFERENCES products (id)  ON DELETE RESTRICT,
  CONSTRAINT fk_mov_order    FOREIGN KEY (order_id)    REFERENCES orders (id)    ON DELETE RESTRICT,
  CONSTRAINT fk_mov_sale     FOREIGN KEY (sale_id)     REFERENCES sales (id)     ON DELETE RESTRICT,
  CONSTRAINT fk_mov_purchase FOREIGN KEY (purchase_id) REFERENCES purchases (id) ON DELETE RESTRICT,
  CONSTRAINT fk_mov_user     FOREIGN KEY (created_by)  REFERENCES users (id)     ON DELETE SET NULL,
  CONSTRAINT ck_mov_change CHECK (change_qty <> 0),
  CONSTRAINT ck_mov_after  CHECK (quantity_after >= 0),
  CONSTRAINT ck_mov_one_ref CHECK ((order_id IS NOT NULL) + (sale_id IS NOT NULL) + (purchase_id IS NOT NULL) <= 1),
  CONSTRAINT ck_mov_order_ref CHECK ((movement_type IN ('order','order_cancel')) = (order_id IS NOT NULL)),
  CONSTRAINT ck_mov_sale_ref  CHECK ((movement_type IN ('sale','sale_void'))     = (sale_id IS NOT NULL)),
  CONSTRAINT ck_mov_po_ref    CHECK ((movement_type = 'purchase')                = (purchase_id IS NOT NULL))
) ENGINE=InnoDB;

INSERT INTO schema_migrations (version) VALUES ('004_expenses_movements');
