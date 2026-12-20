-- DukaanDesk Phase 2A | 005: session store and audit log
USE dukaandesk;

-- Layout required by the express-mysql-session package (we create it ourselves
-- so the app's database user does not need CREATE rights).
CREATE TABLE sessions (
  session_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  expires    INT UNSIGNED NOT NULL,
  data       MEDIUMTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
  PRIMARY KEY (session_id),
  KEY ix_sessions_expires (expires)
) ENGINE=InnoDB;

-- Who did what. details is small JSON about the change (ids, old/new status ...).
-- NEVER store passwords, hashes, session ids, tokens or full customer addresses here.
CREATE TABLE audit_logs (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     BIGINT UNSIGNED NULL,
  action      VARCHAR(60) NOT NULL,                          -- 'auth.login', 'product.update', 'order.status' ...
  entity_type VARCHAR(40) NULL,
  entity_id   VARCHAR(40) NULL,
  details     JSON NULL,
  ip_address  VARCHAR(45) NULL,
  user_agent  VARCHAR(255) NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_audit_time (created_at),
  KEY ix_audit_user_time (user_id, created_at),
  KEY ix_audit_entity (entity_type, entity_id),
  KEY ix_audit_action (action),
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB;

INSERT INTO schema_migrations (version) VALUES ('005_security_ops');
