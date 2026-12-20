#!/usr/bin/env bash
# Creates the two least-privilege MySQL accounts the backend will use (Phase 2B).
#   public account : may read ONLY the public views and run checkout / order-confirmation procedures
#   owner  account : the owner dashboard; no DELETE on business history, cannot change stock numbers directly,
#                    cannot edit the audit log, cannot alter the schema
# Passwords come from the environment, are never written to a file and never printed:
#   DD_PUBLIC_PASSWORD='...' DD_OWNER_PASSWORD='...' MYSQL_CMD="mysql -u root -p" \
#     ./security/setup-db-users.sh dukaandesk dukaandesk_public dukaandesk_owner [host]
# Safe to run again: it re-applies the same grants.
set -euo pipefail
DB=${1:?database}; PUB=${2:?public user}; OWN=${3:?owner user}; HOST=${4:-localhost}
MYSQL_CMD=${MYSQL_CMD:-mysql -u root}
for n in "$DB" "$PUB" "$OWN"; do [[ "$n" =~ ^[A-Za-z0-9_]{1,32}$ ]] || { echo "Invalid name: $n" >&2; exit 2; }; done
[[ "$HOST" =~ ^[A-Za-z0-9_.%:-]{1,60}$ ]] || { echo "Invalid host" >&2; exit 2; }
[ "$PUB" != "$OWN" ] || { echo "The two accounts must differ" >&2; exit 2; }
for v in DD_PUBLIC_PASSWORD DD_OWNER_PASSWORD; do
  p="${!v:-}"; [ ${#p} -ge 16 ] || { echo "$v must be set and at least 16 characters" >&2; exit 2; }
  [[ "$p" != *\'* && "$p" != *\\* ]] || { echo "$v must not contain ' or \\" >&2; exit 2; }
done
[ "$DD_PUBLIC_PASSWORD" != "$DD_OWNER_PASSWORD" ] || { echo "Use different passwords" >&2; exit 2; }
D="\`$DB\`"
$MYSQL_CMD <<SQL
CREATE USER IF NOT EXISTS '$PUB'@'$HOST' IDENTIFIED BY '$DD_PUBLIC_PASSWORD';
CREATE USER IF NOT EXISTS '$OWN'@'$HOST' IDENTIFIED BY '$DD_OWNER_PASSWORD';
ALTER USER '$PUB'@'$HOST' IDENTIFIED BY '$DD_PUBLIC_PASSWORD' WITH MAX_USER_CONNECTIONS 20;
ALTER USER '$OWN'@'$HOST' IDENTIFIED BY '$DD_OWNER_PASSWORD' WITH MAX_USER_CONNECTIONS 20;
REVOKE ALL PRIVILEGES, GRANT OPTION FROM '$PUB'@'$HOST';
REVOKE ALL PRIVILEGES, GRANT OPTION FROM '$OWN'@'$HOST';

-- PUBLIC: views + two procedures. Nothing else.
GRANT SELECT ON $D.v_public_categories     TO '$PUB'@'$HOST';
GRANT SELECT ON $D.v_public_products       TO '$PUB'@'$HOST';
GRANT SELECT ON $D.v_public_product_images TO '$PUB'@'$HOST';
GRANT SELECT ON $D.v_public_shop           TO '$PUB'@'$HOST';
GRANT EXECUTE ON PROCEDURE $D.sp_place_order        TO '$PUB'@'$HOST';
GRANT EXECUTE ON PROCEDURE $D.sp_get_order_by_token TO '$PUB'@'$HOST';

-- OWNER: read everything; write only what the dashboard edits directly.
GRANT SELECT ON $D.* TO '$OWN'@'$HOST';
GRANT INSERT, UPDATE ON $D.products           TO '$OWN'@'$HOST';
GRANT INSERT, UPDATE, DELETE ON $D.product_images TO '$OWN'@'$HOST';
GRANT INSERT, UPDATE ON $D.categories         TO '$OWN'@'$HOST';
GRANT INSERT, UPDATE ON $D.suppliers          TO '$OWN'@'$HOST';
GRANT INSERT, UPDATE ON $D.customers          TO '$OWN'@'$HOST';
GRANT INSERT, UPDATE ON $D.expense_categories TO '$OWN'@'$HOST';
GRANT INSERT, UPDATE, DELETE ON $D.expenses   TO '$OWN'@'$HOST';
GRANT UPDATE ON $D.shop_settings              TO '$OWN'@'$HOST';
GRANT UPDATE (reorder_level) ON $D.inventory  TO '$OWN'@'$HOST';
GRANT UPDATE (display_name, password_hash, password_changed_at) ON $D.users TO '$OWN'@'$HOST';
GRANT INSERT ON $D.audit_logs                 TO '$OWN'@'$HOST';
GRANT INSERT, UPDATE, DELETE ON $D.sessions   TO '$OWN'@'$HOST';
GRANT EXECUTE ON PROCEDURE $D.sp_owner_place_order   TO '$OWN'@'$HOST';
GRANT EXECUTE ON PROCEDURE $D.sp_change_order_status TO '$OWN'@'$HOST';
GRANT EXECUTE ON PROCEDURE $D.sp_record_sale         TO '$OWN'@'$HOST';
GRANT EXECUTE ON PROCEDURE $D.sp_void_sale           TO '$OWN'@'$HOST';
GRANT EXECUTE ON PROCEDURE $D.sp_receive_purchase    TO '$OWN'@'$HOST';
GRANT EXECUTE ON PROCEDURE $D.sp_adjust_stock        TO '$OWN'@'$HOST';
GRANT EXECUTE ON PROCEDURE $D.sp_set_stock           TO '$OWN'@'$HOST';
GRANT EXECUTE ON PROCEDURE $D.sp_login_failed        TO '$OWN'@'$HOST';
GRANT EXECUTE ON PROCEDURE $D.sp_login_succeeded     TO '$OWN'@'$HOST';
GRANT EXECUTE ON PROCEDURE $D.sp_financial_summary   TO '$OWN'@'$HOST';
SQL
echo "Accounts '$PUB' and '$OWN' configured for database $DB."
