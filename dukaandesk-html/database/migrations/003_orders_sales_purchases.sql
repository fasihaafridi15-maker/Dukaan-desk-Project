-- DukaanDesk Phase 2A | 003: online orders, walk-in sales, supplier purchases
USE dukaandesk;

-- ============================ ONLINE ORDERS (COD) ==========================
CREATE TABLE orders (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_number   VARCHAR(20)  NOT NULL,                     -- DD-1043, from sequences
  public_token   CHAR(32)     NOT NULL,                     -- random; lets a buyer open ONLY their own confirmation page
  customer_id    BIGINT UNSIGNED NOT NULL,
  -- delivery details frozen at order time (history stays correct if the customer changes later)
  ship_name      VARCHAR(100) NOT NULL,
  ship_phone     CHAR(11)     NOT NULL,
  ship_email     VARCHAR(254) NULL,
  ship_city      VARCHAR(60)  NOT NULL,
  ship_address   VARCHAR(255) NOT NULL,
  status         ENUM('pending','processing','completed','cancelled') NOT NULL DEFAULT 'pending',
  payment_method ENUM('cod')  NOT NULL DEFAULT 'cod',
  created_via    ENUM('storefront','owner') NOT NULL DEFAULT 'storefront',
  subtotal       DECIMAL(12,2) NOT NULL,                    -- sum of items, server-calculated
  delivery_fee   DECIMAL(10,2) NOT NULL DEFAULT 0.00,       -- from the rule in force at order time
  total          DECIMAL(12,2) NOT NULL,                    -- amount the rider collects; never recalculated later
  cancel_reason  VARCHAR(255) NULL,
  placed_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at   DATETIME NULL,
  cancelled_at   DATETIME NULL,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_orders_number (order_number),
  UNIQUE KEY uq_orders_token  (public_token),
  KEY ix_orders_status_placed (status, placed_at),
  KEY ix_orders_customer      (customer_id, placed_at),
  KEY ix_orders_placed        (placed_at),
  KEY ix_orders_ship_phone    (ship_phone),
  CONSTRAINT fk_orders_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE RESTRICT,
  CONSTRAINT ck_orders_money    CHECK (subtotal >= 0 AND delivery_fee >= 0 AND total = subtotal + delivery_fee),
  CONSTRAINT ck_orders_phone    CHECK (ship_phone REGEXP '^03[0-9]{9}$'),
  CONSTRAINT ck_orders_done_ts  CHECK ((status = 'completed') = (completed_at IS NOT NULL)),
  CONSTRAINT ck_orders_cancel_ts CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))
) ENGINE=InnoDB;

-- Price/cost/name snapshots: later product edits never change old orders.
CREATE TABLE order_items (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id     BIGINT UNSIGNED NOT NULL,
  product_id   INT UNSIGNED    NOT NULL,
  product_sku  VARCHAR(30)     NOT NULL,
  product_name VARCHAR(150)    NOT NULL,
  quantity     INT UNSIGNED    NOT NULL,
  unit_price   DECIMAL(10,2)   NOT NULL,
  unit_cost    DECIMAL(10,2)   NOT NULL,                    -- owner-only; used for profit
  line_total   DECIMAL(12,2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_order_items_line (order_id, product_id),    -- one line per product
  KEY ix_order_items_product (product_id),
  CONSTRAINT fk_order_items_order   FOREIGN KEY (order_id)   REFERENCES orders (id)   ON DELETE CASCADE,
  CONSTRAINT fk_order_items_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE RESTRICT,
  CONSTRAINT ck_order_items_qty   CHECK (quantity >= 1),
  CONSTRAINT ck_order_items_price CHECK (unit_price > 0 AND unit_cost >= 0)
) ENGINE=InnoDB;

-- Status timeline shown as "order history" in the owner dashboard.
CREATE TABLE order_status_history (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id    BIGINT UNSIGNED NOT NULL,
  from_status ENUM('pending','processing','completed','cancelled') NULL,   -- NULL = order created
  to_status   ENUM('pending','processing','completed','cancelled') NOT NULL,
  changed_by  BIGINT UNSIGNED NULL,                                        -- NULL = customer checkout
  note        VARCHAR(255) NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_osh_order (order_id, created_at),
  CONSTRAINT fk_osh_order FOREIGN KEY (order_id)   REFERENCES orders (id) ON DELETE CASCADE,
  CONSTRAINT fk_osh_user  FOREIGN KEY (changed_by) REFERENCES users (id)  ON DELETE SET NULL
) ENGINE=InnoDB;

-- ============================ WALK-IN SALES ================================
-- Online sales are NOT copied here: they are the orders above. Reports combine both (migration 006).
CREATE TABLE sales (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sale_number    VARCHAR(20) NOT NULL,                      -- S-311
  payment_method ENUM('cash','easypaisa','jazzcash','bank_transfer') NOT NULL DEFAULT 'cash',
  total          DECIMAL(12,2) NOT NULL,                    -- receipt amount, server-calculated
  sold_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  recorded_by    BIGINT UNSIGNED NULL,
  voided_at      DATETIME NULL,                             -- sales are never edited; a mistake is voided (stock returns)
  void_reason    VARCHAR(255) NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sales_number (sale_number),
  KEY ix_sales_sold_at (sold_at),
  KEY ix_sales_method (payment_method),
  CONSTRAINT fk_sales_user FOREIGN KEY (recorded_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT ck_sales_total CHECK (total >= 0)
) ENGINE=InnoDB;

CREATE TABLE sale_items (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sale_id      BIGINT UNSIGNED NOT NULL,
  product_id   INT UNSIGNED    NOT NULL,
  product_sku  VARCHAR(30)     NOT NULL,
  product_name VARCHAR(150)    NOT NULL,
  quantity     INT UNSIGNED    NOT NULL,
  unit_price   DECIMAL(10,2)   NOT NULL,
  unit_cost    DECIMAL(10,2)   NOT NULL,
  line_total   DECIMAL(12,2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sale_items_line (sale_id, product_id),
  KEY ix_sale_items_product (product_id),
  CONSTRAINT fk_sale_items_sale    FOREIGN KEY (sale_id)    REFERENCES sales (id)    ON DELETE CASCADE,
  CONSTRAINT fk_sale_items_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE RESTRICT,
  CONSTRAINT ck_sale_items_qty   CHECK (quantity >= 1),
  CONSTRAINT ck_sale_items_price CHECK (unit_price > 0 AND unit_cost >= 0)
) ENGINE=InnoDB;

-- ============================ SUPPLIER PURCHASES ===========================
CREATE TABLE purchases (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  po_number     VARCHAR(20)  NOT NULL,                      -- PO-105
  supplier_id   INT UNSIGNED NOT NULL,
  purchase_date DATE         NOT NULL,
  status        ENUM('received') NOT NULL DEFAULT 'received',
  total         DECIMAL(12,2) NOT NULL,
  recorded_by   BIGINT UNSIGNED NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_purchases_number (po_number),
  KEY ix_purchases_supplier (supplier_id, purchase_date),
  CONSTRAINT fk_purchases_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers (id) ON DELETE RESTRICT,
  CONSTRAINT fk_purchases_user     FOREIGN KEY (recorded_by) REFERENCES users (id)     ON DELETE SET NULL,
  CONSTRAINT ck_purchases_total CHECK (total >= 0)
) ENGINE=InnoDB;

CREATE TABLE purchase_items (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  purchase_id BIGINT UNSIGNED NOT NULL,
  product_id  INT UNSIGNED    NOT NULL,
  quantity    INT UNSIGNED    NOT NULL,
  unit_cost   DECIMAL(10,2)   NOT NULL,
  line_total  DECIMAL(12,2) GENERATED ALWAYS AS (quantity * unit_cost) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_purchase_items_line (purchase_id, product_id),
  KEY ix_purchase_items_product (product_id),
  CONSTRAINT fk_purchase_items_purchase FOREIGN KEY (purchase_id) REFERENCES purchases (id) ON DELETE CASCADE,
  CONSTRAINT fk_purchase_items_product  FOREIGN KEY (product_id)  REFERENCES products (id)  ON DELETE RESTRICT,
  CONSTRAINT ck_purchase_items_qty  CHECK (quantity >= 1),
  CONSTRAINT ck_purchase_items_cost CHECK (unit_cost >= 0)
) ENGINE=InnoDB;

INSERT INTO schema_migrations (version) VALUES ('003_orders_sales_purchases');
