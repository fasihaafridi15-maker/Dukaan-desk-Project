-- DukaanDesk Phase 2A | 000: create the database and the migration log
-- Needs MySQL 8.0.16 or newer (CHECK constraints are only enforced from 8.0.16).
-- Run as a MySQL admin user (for example root). Safe to run more than once.

CREATE DATABASE IF NOT EXISTS dukaandesk
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

USE dukaandesk;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version     VARCHAR(100) NOT NULL,
  applied_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (version)
) ENGINE=InnoDB;

INSERT IGNORE INTO schema_migrations (version) VALUES ('000_create_database');
