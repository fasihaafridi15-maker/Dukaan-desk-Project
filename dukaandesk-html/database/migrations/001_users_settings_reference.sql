-- DukaanDesk Phase 2A | 001: owner account, shop settings, categories, customers, suppliers, counters
USE dukaandesk;

-- ---------------------------------------------------------------------------
-- users: only the shop owner can sign in. There is NO public registration.
-- The first owner row is created by a setup script (Phase 2C), never by SQL
-- in this repository, so no password or hash is ever committed.
-- ---------------------------------------------------------------------------
CREATE TABLE users (
  id                    BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  email                 VARCHAR(254)     NOT NULL,
  password_hash         VARCHAR(255)     NOT NULL,          -- bcrypt hash only, never a password
  display_name          VARCHAR(100)     NOT NULL,
  role                  ENUM('owner')    NOT NULL DEFAULT 'owner',
  is_active             TINYINT(1)       NOT NULL DEFAULT 1,
  failed_login_attempts SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  locked_until          DATETIME         NULL,
  last_login_at         DATETIME         NULL,
  password_changed_at   DATETIME         NULL,
  created_at            DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),                        -- case-insensitive collation
  CONSTRAINT ck_users_email CHECK (email LIKE '%_@_%._%')
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
-- shop_settings: exactly one row (id is forced to 1).
-- Public storefront reads shop name/contact/delivery rules; owner edits them.
-- ---------------------------------------------------------------------------
CREATE TABLE shop_settings (
  id                 TINYINT UNSIGNED NOT NULL DEFAULT 1,
  shop_name          VARCHAR(100)  NOT NULL,
  owner_name         VARCHAR(100)  NOT NULL,
  phone              VARCHAR(20)   NOT NULL,
  email              VARCHAR(254)  NOT NULL,                -- public contact email, not the login
  address            VARCHAR(255)  NOT NULL,
  city               VARCHAR(100)  NOT NULL,
  opening_hours      VARCHAR(100)  NOT NULL,
  delivery_fee       DECIMAL(10,2) NOT NULL DEFAULT 250.00,
  free_delivery_over DECIMAL(10,2) NOT NULL DEFAULT 5000.00,
  currency           CHAR(3)       NOT NULL DEFAULT 'PKR',
  updated_at         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT ck_settings_single_row CHECK (id = 1),
  CONSTRAINT ck_settings_fee        CHECK (delivery_fee >= 0),
  CONSTRAINT ck_settings_free_over  CHECK (free_delivery_over >= 0)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
-- categories (storefront categories)
-- ---------------------------------------------------------------------------
CREATE TABLE categories (
  id               SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name             VARCHAR(60)  NOT NULL,
  slug             VARCHAR(60)  NOT NULL,
  cover_image_path VARCHAR(255) NULL,                       -- existing photo path, e.g. images/products/clothing/cl3.jpg
  sort_order       SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  is_active        TINYINT(1)   NOT NULL DEFAULT 1,
  created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_categories_name (name),
  UNIQUE KEY uq_categories_slug (slug),
  CONSTRAINT ck_categories_slug CHECK (slug REGEXP '^[a-z0-9]+(-[a-z0-9]+)*$')
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
-- expense_categories (Rent, Electricity, Stock purchase, Salary, ...)
-- ---------------------------------------------------------------------------
CREATE TABLE expense_categories (
  id         SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name       VARCHAR(60) NOT NULL,
  is_active  TINYINT(1)  NOT NULL DEFAULT 1,
  created_at DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_expense_categories_name (name)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
-- customers: one row per person, identified by mobile number.
-- Storefront checkout finds-or-creates the row by phone. Each order also keeps
-- its own copy of the delivery details (see orders), so editing a customer
-- later never rewrites history.
-- ---------------------------------------------------------------------------
CREATE TABLE customers (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name       VARCHAR(100) NOT NULL,
  phone      CHAR(11)     NOT NULL,                         -- canonical form 03XXXXXXXXX
  email      VARCHAR(254) NULL,
  city       VARCHAR(60)  NOT NULL,
  address    VARCHAR(255) NOT NULL,
  source     ENUM('storefront','owner') NOT NULL DEFAULT 'storefront',
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_customers_phone (phone),
  KEY ix_customers_name (name),
  KEY ix_customers_city (city),
  CONSTRAINT ck_customers_phone CHECK (phone REGEXP '^03[0-9]{9}$'),
  CONSTRAINT ck_customers_name  CHECK (CHAR_LENGTH(TRIM(name)) >= 3)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
-- suppliers (deactivate instead of delete once purchases exist)
-- ---------------------------------------------------------------------------
CREATE TABLE suppliers (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name           VARCHAR(150) NOT NULL,
  contact_person VARCHAR(100) NULL,
  phone          VARCHAR(20)  NOT NULL,
  email          VARCHAR(254) NULL,
  city           VARCHAR(60)  NULL,
  address        VARCHAR(255) NULL,
  supplies       VARCHAR(255) NULL,                         -- "Clothing: lawn, khaddar, dupattas"
  is_active      TINYINT(1)   NOT NULL DEFAULT 1,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_suppliers_name (name),
  KEY ix_suppliers_active (is_active),
  CONSTRAINT ck_suppliers_name CHECK (CHAR_LENGTH(TRIM(name)) >= 3)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
-- sequences: gap-tolerant, race-safe counters for human order numbers.
--   UPDATE sequences SET next_value = LAST_INSERT_ID(next_value + 1) WHERE name = 'order';
--   then read LAST_INSERT_ID() -> DD-<n>. Runs inside the order transaction.
-- ---------------------------------------------------------------------------
CREATE TABLE sequences (
  name       VARCHAR(30)     NOT NULL,
  next_value BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (name)
) ENGINE=InnoDB;

INSERT INTO schema_migrations (version) VALUES ('001_users_settings_reference');
