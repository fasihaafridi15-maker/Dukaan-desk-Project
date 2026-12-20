-- DukaanDesk Phase 2A | 002: products, product images, inventory
USE dukaandesk;

CREATE TABLE products (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  sku         VARCHAR(30)  NOT NULL,
  name        VARCHAR(150) NOT NULL,
  category_id SMALLINT UNSIGNED NOT NULL,
  description VARCHAR(1000) NULL,
  price       DECIMAL(10,2) NOT NULL,                       -- selling price (PKR)
  cost        DECIMAL(10,2) NOT NULL DEFAULT 0.00,          -- owner-only, never in public API
  status      ENUM('active','draft','archived') NOT NULL DEFAULT 'active',  -- archived = "deleted" but kept for order history
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_products_sku (sku),
  KEY ix_products_category_status (category_id, status),
  KEY ix_products_status (status),
  KEY ix_products_name (name),
  CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE RESTRICT,
  CONSTRAINT ck_products_price CHECK (price > 0),
  CONSTRAINT ck_products_cost  CHECK (cost >= 0),
  CONSTRAINT ck_products_name  CHECK (CHAR_LENGTH(TRIM(name)) >= 3),
  CONSTRAINT ck_products_sku   CHECK (CHAR_LENGTH(TRIM(sku)) >= 3)
) ENGINE=InnoDB;

-- Image PATHS only (existing files under images/products/...). No uploads.
-- Lowest sort_order is the main photo.
CREATE TABLE product_images (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id INT UNSIGNED NOT NULL,
  path       VARCHAR(255) NOT NULL,
  sort_order SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_product_images_order (product_id, sort_order),
  CONSTRAINT fk_product_images_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Stock lives here, 1:1 with products. Only the inventory service changes
-- `quantity`, and every change writes an inventory_movements row (migration 004).
CREATE TABLE inventory (
  product_id    INT UNSIGNED NOT NULL,
  quantity      INT          NOT NULL DEFAULT 0,
  reorder_level INT UNSIGNED NOT NULL DEFAULT 5,
  updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (product_id),
  KEY ix_inventory_quantity (quantity),
  CONSTRAINT fk_inventory_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE RESTRICT,
  CONSTRAINT ck_inventory_quantity CHECK (quantity >= 0)     -- stock can never go negative
) ENGINE=InnoDB;

INSERT INTO schema_migrations (version) VALUES ('002_catalog_inventory');
