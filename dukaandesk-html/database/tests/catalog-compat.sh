#!/usr/bin/env bash
# Loads the 62 Phase 1 products into a DISPOSABLE database and checks nothing is lost or rejected.
#   MYSQL_CMD="mysql -u root -p" ./tests/catalog-compat.sh
set -uo pipefail
cd "$(dirname "$0")/.."; ROOT=$(cd .. && pwd)
MYSQL_CMD=${MYSQL_CMD:-mysql -u root}; export MYSQL_CMD
DB="dukaandesk_test_$(od -An -N4 -tx1 /dev/urandom | tr -d ' \n')"
[[ "$DB" =~ ^dukaandesk_test_[0-9a-f]{8}$ ]] || { echo "bad name"; exit 2; }
trap '$MYSQL_CMD -e "DROP DATABASE IF EXISTS \`$DB\`" 2>/dev/null' EXIT
$MYSQL_CMD -e "CREATE DATABASE \`$DB\`" || exit 2
./migrate.sh --db "$DB" >/dev/null 2>&1 || { echo "FAIL migrations"; exit 1; }
node tests/catalog-to-sql.js > /tmp/catalog-$DB.sql 2> /tmp/catalog-$DB.json || { echo "FAIL generator"; exit 1; }
if $MYSQL_CMD --init-command="SET time_zone='+00:00'" "$DB" < /tmp/catalog-$DB.sql >/dev/null; then echo "PASS  all catalogue SQL accepted by the schema"; else echo "FAIL  schema rejected catalogue data"; exit 1; fi
v() { $MYSQL_CMD --batch --skip-column-names "$DB" -e "$1"; }
exp=$(node -e "const j=JSON.parse(require('fs').readFileSync('/tmp/catalog-$DB.json','utf8'));console.log(j.products+' '+j.stock)")
set -- $exp; fail=0
chk() { [ "$2" = "$3" ] && echo "PASS  $1" || { echo "FAIL  $1 (expected $3, got $2)"; fail=1; }; }
chk "62 products loaded" "$(v 'SELECT COUNT(*) FROM products')" "62"
chk "catalogue count matches ($1)" "$(v 'SELECT COUNT(*) FROM products')" "$1"
chk "one inventory row per product" "$(v 'SELECT COUNT(*) FROM inventory')" "62"
chk "total stock equals Phase 1 total ($2)" "$(v 'SELECT SUM(quantity) FROM inventory')" "$2"
chk "7 categories all used, none missing" "$(v 'SELECT COUNT(DISTINCT category_id) FROM products')" "7"
chk "every product has an image row" "$(v 'SELECT COUNT(*) FROM products p WHERE NOT EXISTS (SELECT 1 FROM product_images i WHERE i.product_id=p.id)')" "0"
chk "all 62 products are visible in the public view" "$(v 'SELECT COUNT(*) FROM v_public_products')" "62"
chk "no product has cost >= price" "$(v 'SELECT COUNT(*) FROM products WHERE cost >= price')" "0"
missing=0; while read -r pth; do [ -f "$ROOT/$pth" ] || { echo "   missing file: $pth"; missing=$((missing+1)); }; done < <(v 'SELECT path FROM product_images')
chk "every stored image path exists on disk under the project" "$missing" "0"
chk "stock ledger agrees with stock after loading" "$(v 'SELECT COUNT(*) FROM inventory i WHERE i.quantity <> (SELECT COALESCE(SUM(change_qty),0) FROM inventory_movements m WHERE m.product_id=i.product_id)')" "0"
rm -f /tmp/catalog-$DB.sql /tmp/catalog-$DB.json
[ $fail -eq 0 ] && echo "catalog-compat: ALL PASSED" || { echo "catalog-compat: FAILURES"; exit 1; }
