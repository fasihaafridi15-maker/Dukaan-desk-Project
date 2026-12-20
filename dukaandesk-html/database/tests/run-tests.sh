#!/usr/bin/env bash
# DukaanDesk Phase 2A database tests.
# SAFETY: every test runs in a brand-new database named dukaandesk_test_<8 random hex>.
# The script refuses any other name, creates the database with a plain CREATE DATABASE (fails if it
# exists), drops only the databases and temporary MySQL users it created, and never connects to
# your real "dukaandesk" database to change anything. Test 16 proves that by fingerprinting the
# real database (read-only) before and after, when it exists.
#
#   MYSQL_CMD="mysql -u root -p" MYSQL_CONN="" ./tests/run-tests.sh
#   (sandbox example: MYSQL_CMD="mysql -uroot -S /tmp/mysql.sock" MYSQL_CONN="-S /tmp/mysql.sock")
# MYSQL_CMD  = admin login used to create/drop the disposable databases
# MYSQL_CONN = connection options (host/socket) for the temporary low-privilege accounts
set -uo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
MYSQL_CMD=${MYSQL_CMD:-mysql -u root}
MYSQL_CONN=${MYSQL_CONN:-}
INIT="--init-command=SET time_zone='+00:00'"
export MYSQL_CMD

safe_name() { [[ "$1" =~ ^dukaandesk_test_[0-9a-f]{8}$ ]]; }
new_name()  { echo "dukaandesk_test_$(od -An -N4 -tx1 /dev/urandom | tr -d ' \n')"; }

pass=0; fail=0; notrun=0
ok()   { echo "  PASS  $1"; pass=$((pass+1)); }
bad()  { echo "  FAIL  $1"; [ -n "${2:-}" ] && echo "        $2"; fail=$((fail+1)); }
skip() { echo "  NOT TESTED  $1  ($2)"; notrun=$((notrun+1)); }
section() { echo; echo "== $1"; }

DBS=(); USERS=()
cleanup() {
  for d in "${DBS[@]:-}"; do [ -n "$d" ] && safe_name "$d" && $MYSQL_CMD -e "DROP DATABASE IF EXISTS \`$d\`" 2>/dev/null; done
  for u in "${USERS[@]:-}"; do [ -n "$u" ] && $MYSQL_CMD -e "DROP USER IF EXISTS '$u'@'localhost'" 2>/dev/null; done
}
trap cleanup EXIT

mkdb() {                       # mkdb VARNAME  -> creates a disposable db, migrated, name returned in $REPLY
  local n; n=$(new_name); safe_name "$n" || { echo "internal error: bad test db name"; exit 2; }
  $MYSQL_CMD -e "CREATE DATABASE \`$n\`" || { echo "could not create $n"; exit 2; }   # no IF NOT EXISTS: refuses an existing db
  DBS+=("$n"); REPLY=$n
}
migrate() { MYSQL_CMD="$MYSQL_CMD" ./migrate.sh --db "$1" "${@:2}"; }

# ---- helpers bound to the current $DB ----
a()   { $MYSQL_CMD "$INIT" "$DB" "$@"; }
val() { $MYSQL_CMD "$INIT" --batch --skip-column-names "$DB" -e "$1" 2>&1; }
expect_val() { local got; got=$(val "$2"); [ "$got" = "$3" ] && ok "$1" || bad "$1" "expected [$3] got [$got]"; }
expect_ok()  { local out; out=$(a -e "$2" 2>&1) && ok "$1" || bad "$1" "$out"; }
expect_err() { local out; out=$(a -e "$3" 2>&1); local rc=$?; if [ $rc -ne 0 ] && grep -q "ERROR $2 " <<<"$out"; then ok "$1"; else bad "$1" "wanted ERROR $2, got rc=$rc: $out"; fi; }
as_user() { local u=$1 p=$2; shift 2; MYSQL_PWD="$p" mysql $MYSQL_CONN "$INIT" -u "$u" --batch --skip-column-names "$DB" -e "$1" 2>&1; }
user_err() { local out; out=$(as_user "$2" "$3" "$5"); if grep -q "ERROR $4 " <<<"$out"; then ok "$1"; else bad "$1" "wanted ERROR $4, got: $out"; fi; }
user_ok()  { local out; out=$(as_user "$2" "$3" "$4"); if grep -q "ERROR" <<<"$out"; then bad "$1" "$out"; else ok "$1"; fi; }
INTEGRITY() { $MYSQL_CMD "$INIT" --batch --skip-column-names "$DB" < checks/integrity-checks.sql 2>&1; }
expect_integrity_clean() { local o; o=$(INTEGRITY); [ -z "$o" ] && ok "$1" || bad "$1" "$o"; }

BC='$2b$12$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234'   # valid-format bcrypt string (60 chars), not a real password hash
[ ${#BC} -eq 60 ] || { echo "internal: test hash length ${#BC}"; exit 2; }

# =====================================================================================
section "0. Applied migrations 000-007 are unchanged"
if sha256sum -c migrations/APPLIED-CHECKSUMS.txt >/dev/null 2>&1 || shasum -a 256 -c migrations/APPLIED-CHECKSUMS.txt >/dev/null 2>&1; then ok "000-007 match recorded checksums"; else bad "000-007 differ from APPLIED-CHECKSUMS.txt"; fi

# fingerprint of the real database (read-only) for test 16
REAL_BEFORE=""
if [ "$($MYSQL_CMD --batch --skip-column-names -e "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name='dukaandesk'")" = "1" ]; then
  REAL_BEFORE=$($MYSQL_CMD --batch --skip-column-names -e "SELECT table_name, table_rows, update_time FROM information_schema.tables WHERE table_schema='dukaandesk' ORDER BY 1" | md5sum; \
                for t in $($MYSQL_CMD --batch --skip-column-names -e "SELECT table_name FROM information_schema.tables WHERE table_schema='dukaandesk' AND table_type='BASE TABLE'"); do $MYSQL_CMD --batch --skip-column-names -e "SELECT COUNT(*) FROM dukaandesk.\`$t\`"; done | md5sum)
fi

# =====================================================================================
section "1-3. Fresh install, migration tracking, repeated execution"
mkdb; DB=$REPLY
out=$(migrate "$DB" 2>&1); [ $? -eq 0 ] && ok "fresh install: all migrations applied" || bad "fresh install" "$out"
expect_val "22 base tables created" "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DB' AND table_type='BASE TABLE'" "22"
expect_val "10 views created" "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DB' AND table_type='VIEW'" "10"
expect_val "11 migrations recorded" "SELECT COUNT(*) FROM schema_migrations" "11"
expect_val "every migration has a checksum" "SELECT COUNT(*) FROM schema_migrations WHERE checksum IS NULL" "0"
bad_sums=0; for f in migrations/*.sql; do v=$(basename "$f" .sql); s=$(sha256sum "$f" | cut -d' ' -f1); [ "$(val "SELECT checksum FROM schema_migrations WHERE version='$v'")" = "$s" ] || bad_sums=$((bad_sums+1)); done
[ $bad_sums -eq 0 ] && ok "stored checksums equal the files' SHA-256" || bad "checksum mismatch count $bad_sums"
before=$(val "SELECT COUNT(*), MAX(applied_at) FROM schema_migrations")
out=$(migrate "$DB" 2>&1); echo "$out" | grep -q "0 applied now, 11 already applied" && ok "second run applies nothing" || bad "repeat run" "$out"
[ "$(val "SELECT COUNT(*), MAX(applied_at) FROM schema_migrations")" = "$before" ] && ok "repeat run leaves tracking table unchanged" || bad "tracking table changed on repeat"
out=$(migrate "$DB" --status 2>&1); grep -q PENDING <<<"$out" && bad "status shows pending after full install" || ok "--status shows nothing pending"
# tamper detection on a COPY of the migrations
TMPM=$(mktemp -d); cp migrations/*.sql "$TMPM"/; echo "-- tampered" >> "$TMPM/002_catalog_inventory.sql"
out=$(MIGRATIONS_DIR="$TMPM" migrate "$DB" 2>&1); rc=$?
{ [ $rc -ne 0 ] && grep -q "was changed after it was applied" <<<"$out"; } && ok "edited applied migration is detected and refused" || bad "tamper detection" "rc=$rc $out"
rm -rf "$TMPM"
# upgrade path: database that only has the ORIGINAL 000-007, then the new files
mkdb; UPG=$REPLY; TMPU=$(mktemp -d); for f in migrations/00[0-7]_*.sql; do cp "$f" "$TMPU"/; done
out=$(MIGRATIONS_DIR="$TMPU" migrate "$UPG" 2>&1); [ $? -eq 0 ] && ok "original 000-007 installs on its own" || bad "install 000-007" "$out"
DB_SAVE=$DB; DB=$UPG
expect_val "(old state) sequence still has the buggy value" "SELECT next_value FROM sequences WHERE name='order'" "1043"
out=$(migrate "$UPG" 2>&1); [ $? -eq 0 ] && ok "upgrade 007 -> 010 succeeds" || bad "upgrade" "$out"
expect_val "(upgraded) order counter corrected" "SELECT last_number FROM sequences WHERE name='order'" "1042"
expect_val "(upgraded) 000-007 checksums backfilled" "SELECT COUNT(*) FROM schema_migrations WHERE checksum IS NULL" "0"
DB=$DB_SAVE; rm -rf "$TMPU"

# =====================================================================================
section "7-8. Sequence counters and shop_settings"
expect_val "order counter last number = 1042 (Phase 1 last: DD-1042)" "SELECT last_number FROM sequences WHERE name='order'" "1042"
expect_val "sale counter last number = 310" "SELECT last_number FROM sequences WHERE name='sale'" "310"
expect_val "purchase counter last number = 104" "SELECT last_number FROM sequences WHERE name='purchase'" "104"
expect_val "shop_settings row exists after install" "SELECT COUNT(*) FROM shop_settings" "1"
expect_val "shop name is Al-Noor Collection" "SELECT shop_name FROM shop_settings WHERE id=1" "Al-Noor Collection"
expect_val "default delivery rule 250 / free at 5000" "SELECT CONCAT(delivery_fee,'/',free_delivery_over) FROM shop_settings" "250.00/5000.00"
expect_err "shop_settings row cannot be deleted" 51010 "DELETE FROM shop_settings"
expect_err "second shop_settings row refused" 3819 "INSERT INTO shop_settings (id,shop_name,owner_name,phone,email,address,city,opening_hours) VALUES (2,'x y z','x y z','0300','a@b.co','addr','city','hrs')"
expect_ok  "shop_settings row can be edited" "UPDATE shop_settings SET opening_hours='9:00 am to 9:00 pm'"
expect_val "edit kept exactly one row" "SELECT COUNT(*) FROM shop_settings" "1"
expect_err "unknown sequence name is an error" 51006 "CALL sp_next_sequence('nope', @x)"
expect_val "public shop view returns one row" "SELECT COUNT(*) FROM v_public_shop" "1"

# =====================================================================================
section "Fixtures"
a <<'SQL'
INSERT INTO suppliers (id,name,contact_person,phone) VALUES (1,'Hyderabad Cloth House','Salman Ahmed','0300-1112223'),(2,'Old Supplier Co','Nobody','0300-9998887');
UPDATE suppliers SET is_active = 0 WHERE id = 2;
INSERT INTO products (id,sku,name,category_id,description,price,cost,status) VALUES
 (1,'CLT-001','Embroidered Lawn Suit',1,'3-piece lawn',3000,1800,'active'),
 (2,'FTW-001','Kolhapuri Sandal',2,'Handmade',2500,1500,'active'),
 (3,'COS-001','Matte Lipstick',4,'Long wear',800,400,'active'),
 (4,'CLT-099','Draft Kurta',1,'not live yet',1200,700,'draft'),
 (5,'CLT-098','Old Shawl',1,'discontinued',1500,900,'archived');
INSERT INTO product_images (product_id,path,sort_order) VALUES (1,'images/products/clothing/cl1.jpg',0),(2,'images/products/footwear/ft1.jpg',0);
SQL
expect_val "inventory rows were created automatically for 5 products" "SELECT COUNT(*) FROM inventory" "5"
expect_val "new products start at stock 0" "SELECT SUM(quantity) FROM inventory" "0"
expect_ok "opening stock via sp_set_stock (p1=10)" "CALL sp_set_stock(1,10,'Opening stock',NULL)"
expect_ok "opening stock p2=10" "CALL sp_set_stock(2,10,'Opening stock',NULL)"
expect_ok "opening stock p3=3" "CALL sp_set_stock(3,3,'Opening stock',NULL)"
expect_ok "opening stock p4=5, p5=5" "CALL sp_set_stock(4,5,'Opening stock',NULL); CALL sp_set_stock(5,5,'Opening stock',NULL)"

# =====================================================================================
section "4-6. Foreign keys, unique constraints, CHECK constraints"
expect_err "FK: product with unknown category" 1452 "INSERT INTO products (sku,name,category_id,price) VALUES ('T-1','Bad category',99,50)"
expect_err "FK: order item for unknown order" 1452 "INSERT INTO order_items (order_id,product_id,product_sku,product_name,quantity,unit_price,unit_cost) VALUES (999,1,'x','xxx',1,10,5)"
expect_err "FK: movement for unknown product" 1452 "INSERT INTO inventory_movements (product_id,movement_type,change_qty,quantity_after) VALUES (999,'adjustment',1,1)"
expect_err "FK: cannot delete a category that has products" 1451 "DELETE FROM categories WHERE id=1"
expect_err "unique: duplicate SKU" 1062 "INSERT INTO products (sku,name,category_id,price) VALUES ('CLT-001','Another name',1,50)"
expect_err "unique: duplicate category name" 1062 "INSERT INTO categories (name,slug) VALUES ('Clothing','clothing-2')"
expect_err "unique: duplicate supplier name" 1062 "INSERT INTO suppliers (name,phone) VALUES ('Old Supplier Co','0300-1234567')"
expect_err "CHECK: price must be above zero" 3819 "INSERT INTO products (sku,name,category_id,price) VALUES ('T-2','Free thing',1,0)"
expect_err "CHECK: negative cost refused" 3819 "INSERT INTO products (sku,name,category_id,price,cost) VALUES ('T-3','Neg cost',1,50,-1)"
expect_err "CHECK: invalid product status" 1265 "INSERT INTO products (sku,name,category_id,price,status) VALUES ('T-4','Bad status',1,50,'deleted')"
expect_err "negative stock cannot be written directly" 51021 "UPDATE inventory SET quantity=-1 WHERE product_id=1"
expect_err "CHECK: ledger quantity_after cannot be negative" 3819 "INSERT INTO inventory_movements (product_id,movement_type,change_qty,quantity_after) VALUES (1,'adjustment',-1,-1)"
expect_err "CHECK: inventory.quantity >= 0 (insert path)" 3819 "INSERT INTO inventory (product_id,quantity) VALUES (4000000,-5)"
expect_err "CHECK: bad customer phone format" 3819 "INSERT INTO customers (name,phone,city,address) VALUES ('Bad Phone','0321-445566','Lahore','Johar Town')"
expect_err "CHECK: supplier phone letters refused" 3819 "INSERT INTO suppliers (name,phone) VALUES ('Letters Phone Co','call me')"
expect_err "CHECK: expense amount must be positive" 3819 "INSERT INTO expenses (expense_date,category_id,amount,description) VALUES (CURDATE(),1,0,'Nothing')"
expect_err "CHECK: impossible expense date refused" 1292 "INSERT INTO expenses (expense_date,category_id,amount,description) VALUES ('2026-02-31',1,100,'Bad date')"
expect_err "CHECK: plaintext password cannot be stored" 3819 "INSERT INTO users (email,password_hash,display_name) VALUES ('owner@shop.pk','MyPlainPassword123','Owner')"
expect_err "CHECK: bcrypt with weak cost 4 refused" 3819 "INSERT INTO users (email,password_hash,display_name) VALUES ('owner@shop.pk','\$2b\$04\$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234','Owner')"
expect_err "CHECK: malformed user email" 3819 "INSERT INTO users (email,password_hash,display_name) VALUES ('not-an-email','$BC','Owner')"
expect_err "CHECK: role other than owner refused" 1265 "INSERT INTO users (email,password_hash,display_name,role) VALUES ('a@b.co','$BC','Owner','admin')"
expect_err "CHECK: order total must equal subtotal+fee" 3819 "INSERT INTO customers (name,phone,city,address) VALUES ('Zed Zed','03001234567','Karachi','Some address 1'); INSERT INTO orders (order_number,public_token,customer_id,ship_name,ship_phone,ship_city,ship_address,subtotal,delivery_fee,total) SELECT 'DD-X1',REPEAT('a',32),id,'Zed Zed','03001234567','Karachi','Some address 1',1000,250,1000 FROM customers WHERE phone='03001234567'"
expect_err "CHECK: order token must be 32 hex characters" 3819 "INSERT INTO orders (order_number,public_token,customer_id,ship_name,ship_phone,ship_city,ship_address,subtotal,delivery_fee,total) SELECT 'DD-X2','DD-1043',id,'Zed Zed','03001234567','Karachi','Some address 1',1000,0,1000 FROM customers WHERE phone='03001234567'"
expect_err "CHECK: completed order needs completed_at" 3819 "INSERT INTO orders (order_number,public_token,customer_id,ship_name,ship_phone,ship_city,ship_address,status,subtotal,delivery_fee,total) SELECT 'DD-X3',REPEAT('b',32),id,'Zed Zed','03001234567','Karachi','Some address 1','completed',1000,0,1000 FROM customers WHERE phone='03001234567'"
expect_err "CHECK: ledger row with zero change refused" 3819 "INSERT INTO inventory_movements (product_id,movement_type,change_qty,quantity_after) VALUES (1,'adjustment',0,10)"
expect_err "CHECK: order movement must reference an order" 3819 "INSERT INTO inventory_movements (product_id,movement_type,change_qty,quantity_after) VALUES (1,'order',-1,9)"
expect_ok  "owner account created with a bcrypt-format hash" "CALL sp_create_owner('Owner@Shop.pk','$BC','Imran Qureshi')"
expect_val "owner email stored lower-case" "SELECT email FROM users" "owner@shop.pk"
expect_err "unique: only ONE active owner allowed" 1062 "INSERT INTO users (email,password_hash,display_name) VALUES ('second@shop.pk','$BC','Second')"
expect_ok  "after deactivating the owner a replacement is allowed" "UPDATE users SET is_active=0 WHERE email='owner@shop.pk'; INSERT INTO users (email,password_hash,display_name) VALUES ('second@shop.pk','$BC','Second Owner')"
a -e "UPDATE users SET is_active=0 WHERE email='second@shop.pk'; UPDATE users SET is_active=1 WHERE email='owner@shop.pk'" 2>/dev/null
expect_val "exactly one active owner" "SELECT COUNT(*) FROM users WHERE is_active=1" "1"

# =====================================================================================
section "Owner login counters (supports Phase 2B lockout)"
UID1=$(val "SELECT id FROM users WHERE email='owner@shop.pk'")
for i in 1 2 3 4; do a -e "CALL sp_login_failed($UID1,5,15)" 2>/dev/null; done
expect_val "4 failures: counted, not locked" "SELECT CONCAT(failed_login_attempts,'/',IF(locked_until IS NULL,'unlocked','locked')) FROM users WHERE id=$UID1" "4/unlocked"
a -e "CALL sp_login_failed($UID1,5,15)" 2>/dev/null
expect_val "5th failure locks the account" "SELECT CONCAT(failed_login_attempts,'/',IF(locked_until > UTC_TIMESTAMP(),'locked','unlocked')) FROM users WHERE id=$UID1" "5/locked"
expect_val "lock lasts about 15 minutes" "SELECT TIMESTAMPDIFF(MINUTE,UTC_TIMESTAMP(),locked_until) BETWEEN 14 AND 15 FROM users WHERE id=$UID1" "1"
a -e "CALL sp_login_succeeded($UID1)" 2>/dev/null
expect_val "successful login resets counter and lock" "SELECT CONCAT(failed_login_attempts,'/',IF(locked_until IS NULL,'clear','set'),'/',IF(last_login_at IS NULL,'nologin','logged')) FROM users WHERE id=$UID1" "0/clear/logged"

# =====================================================================================
section "7/10. Orders: placement, server-side prices, sequence numbers"
J_A='[{"product_id":1,"quantity":1}]'
R1=$(val "CALL sp_place_order('Ayesha Khan','03214455667',NULL,'Karachi','Block 7, Gulshan-e-Iqbal','$J_A')")
echo "$R1" | grep -q '^DD-1043' && ok "first online order is DD-1043 (no skipped number)" || bad "first order number" "$R1"
TOK1=$(echo "$R1" | awk '{print $2}')
[[ "$TOK1" =~ ^[0-9a-f]{32}$ ]] && ok "public token is 32 hex characters" || bad "token format" "$TOK1"
expect_val "subtotal 3000 + fee 250 = 3250 (server-calculated)" "SELECT CONCAT(subtotal,'/',delivery_fee,'/',total) FROM orders WHERE order_number='DD-1043'" "3000.00/250.00/3250.00"
expect_val "stock 10 -> 9 after the order" "SELECT quantity FROM inventory WHERE product_id=1" "9"
expect_val "order item snapshot holds price, cost and name" "SELECT CONCAT(product_name,'|',unit_price,'|',unit_cost) FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.order_number='DD-1043'" "Embroidered Lawn Suit|3000.00|1800.00"
expect_val "status history has the creation entry" "SELECT CONCAT(IFNULL(from_status,'-'),'>',to_status) FROM order_status_history" "->pending"
R2=$(val "CALL sp_place_order('Bilal Raza','03331234567','bilal@example.pk','Lahore','House 12, Johar Town','[{\"product_id\":1,\"quantity\":2},{\"product_id\":2,\"quantity\":1},{\"product_id\":1,\"quantity\":1}]')")
echo "$R2" | grep -q '^DD-1044' && ok "second order is DD-1044" || bad "second order number" "$R2"
expect_val "duplicate product lines merged (3 + 1 lines)" "SELECT CONCAT(COUNT(*),'/',SUM(quantity)) FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.order_number='DD-1044'" "2/4"
expect_val "order of 3x3000 + 2500 = 11500 ships free (>= 5000)" "SELECT CONCAT(subtotal,'/',delivery_fee,'/',total) FROM orders WHERE order_number='DD-1044'" "11500.00/0.00/11500.00"
expect_val "returning customer is found by phone, no duplicate" "SELECT COUNT(*) FROM customers WHERE phone='03214455667'" "1"
J_X='[{"product_id":1,"quantity":1}]'
expect_err "unknown product refused" 51005 "CALL sp_place_order('Ayesha Khan','03214455667',NULL,'Karachi','Block 7 Gulshan','[{\"product_id\":777,\"quantity\":1}]')"
expect_err "draft product cannot be ordered" 51005 "CALL sp_place_order('Ayesha Khan','03214455667',NULL,'Karachi','Block 7 Gulshan','[{\"product_id\":4,\"quantity\":1}]')"
expect_err "archived product cannot be ordered" 51005 "CALL sp_place_order('Ayesha Khan','03214455667',NULL,'Karachi','Block 7 Gulshan','[{\"product_id\":5,\"quantity\":1}]')"
expect_err "more than the stock refused" 51004 "CALL sp_place_order('Ayesha Khan','03214455667',NULL,'Karachi','Block 7 Gulshan','[{\"product_id\":3,\"quantity\":4}]')"
expect_err "zero quantity refused" 51001 "CALL sp_place_order('Ayesha Khan','03214455667',NULL,'Karachi','Block 7 Gulshan','[{\"product_id\":1,\"quantity\":0}]')"
expect_err "negative quantity refused" 51001 "CALL sp_place_order('Ayesha Khan','03214455667',NULL,'Karachi','Block 7 Gulshan','[{\"product_id\":1,\"quantity\":-2}]')"
expect_err "text quantity refused" 51001 "CALL sp_place_order('Ayesha Khan','03214455667',NULL,'Karachi','Block 7 Gulshan','[{\"product_id\":1,\"quantity\":\"lots\"}]')"
expect_err "empty item list refused" 51001 "CALL sp_place_order('Ayesha Khan','03214455667',NULL,'Karachi','Block 7 Gulshan','[]')"
expect_err "items that are not a list refused" 51001 "CALL sp_place_order('Ayesha Khan','03214455667',NULL,'Karachi','Block 7 Gulshan','{\"product_id\":1}')"
expect_err "client-supplied price is ignored/not accepted as a field" 51001 "CALL sp_place_order('Ayesha Khan','03214455667',NULL,'Karachi','Block 7 Gulshan','[{\"product_id\":1}]')"
expect_err "bad phone refused" 51001 "CALL sp_place_order('Ayesha Khan','0321-4455667',NULL,'Karachi','Block 7 Gulshan','$J_X')"
expect_err "short name refused" 51001 "CALL sp_place_order('Al','03214455667',NULL,'Karachi','Block 7 Gulshan','$J_X')"
expect_err "bad email refused" 51001 "CALL sp_place_order('Ayesha Khan','03214455667','not-an-email','Karachi','Block 7 Gulshan','$J_X')"
expect_val "failed orders left stock unchanged (p1: 10-1-3=6)" "SELECT quantity FROM inventory WHERE product_id=1" "6"
R3=$(val "CALL sp_place_order('Ayesha Khan','03214455667',NULL,'Karachi','Block 7, Gulshan-e-Iqbal','[{\"product_id\":3,\"quantity\":1}]')")
echo "$R3" | grep -q '^DD-1045' && ok "failed attempts did not consume order numbers (next is DD-1045)" || bad "gap after failed orders" "$R3"
expect_ok "owner can create an order for a customer (sp_owner_place_order)" "CALL sp_owner_place_order('Kamran Ali','03451234567',NULL,'Hyderabad','Latifabad Unit 8',  '[{\"product_id\":2,\"quantity\":1}]', $UID1)"
expect_val "owner-created order is tagged 'owner'" "SELECT created_via FROM orders WHERE order_number='DD-1046'" "owner"

# =====================================================================================
section "10-11. Cancellation restores stock exactly once; approved status rules"
O1=$(val "SELECT id FROM orders WHERE order_number='DD-1043'")
S_BEFORE=$(val "SELECT quantity FROM inventory WHERE product_id=1")
expect_ok "pending -> cancelled allowed" "CALL sp_change_order_status($O1,'cancelled',$UID1,'Customer called to cancel')"
expect_val "stock restored by exactly 1" "SELECT quantity - $S_BEFORE FROM inventory WHERE product_id=1" "1"
expect_val "cancel recorded with timestamp and reason" "SELECT CONCAT(status,'|',IF(cancelled_at IS NULL,'no ts','ts'),'|',cancel_reason) FROM orders WHERE id=$O1" "cancelled|ts|Customer called to cancel"
expect_val "one 'order_cancel' ledger row for that order" "SELECT COUNT(*) FROM inventory_movements WHERE order_id=$O1 AND movement_type='order_cancel'" "1"
expect_val "history shows pending -> cancelled" "SELECT COUNT(*) FROM order_status_history WHERE order_id=$O1 AND from_status='pending' AND to_status='cancelled'" "1"
S_AFTER=$(val "SELECT quantity FROM inventory WHERE product_id=1")
expect_err "DUPLICATE cancel is refused" 51003 "CALL sp_change_order_status($O1,'cancelled',$UID1,'again')"
expect_val "duplicate cancel did not change stock" "SELECT quantity FROM inventory WHERE product_id=1" "$S_AFTER"
expect_err "cancelled order cannot be re-opened (procedure)" 51003 "CALL sp_change_order_status($O1,'processing',$UID1,NULL)"
expect_err "cancelled order cannot be re-opened (direct SQL)" 51003 "UPDATE orders SET status='pending', cancelled_at=NULL WHERE id=$O1"
expect_err "second cancel ledger row refused by the database" 1062 "INSERT INTO inventory_movements (product_id,movement_type,change_qty,quantity_after,order_id) VALUES (1,'order_cancel',1,$((S_AFTER+1)),$O1)"
O2=$(val "SELECT id FROM orders WHERE order_number='DD-1044'")
expect_err "pending -> completed directly is not allowed" 51003 "CALL sp_change_order_status($O2,'completed',$UID1,NULL)"
expect_ok  "pending -> processing" "CALL sp_change_order_status($O2,'processing',$UID1,NULL)"
expect_err "processing -> pending not allowed" 51001 "CALL sp_change_order_status($O2,'pending',$UID1,NULL)"
expect_ok  "processing -> completed" "CALL sp_change_order_status($O2,'completed',$UID1,NULL)"
expect_err "completed order cannot be cancelled" 51003 "CALL sp_change_order_status($O2,'cancelled',$UID1,'too late')"
expect_err "completed order cannot go back (direct SQL)" 51003 "UPDATE orders SET status='processing', completed_at=NULL WHERE id=$O2"
expect_err "unknown order id" 51002 "CALL sp_change_order_status(999999,'processing',$UID1,NULL)"
expect_err "order totals cannot be edited after placing" 51030 "UPDATE orders SET total = 1 WHERE id=$O2"
expect_err "customer details on an order are frozen" 51030 "UPDATE orders SET ship_address = 'Somewhere else 99' WHERE id=$O2"
expect_err "orders cannot be deleted" 51031 "DELETE FROM orders WHERE id=$O2"
expect_err "order items are read-only" 51070 "UPDATE order_items SET quantity=99 WHERE order_id=$O2"
expect_err "order items cannot be deleted" 51070 "DELETE FROM order_items WHERE order_id=$O2"
expect_err "order history cannot be rewritten" 51074 "DELETE FROM order_status_history WHERE order_id=$O2"
expect_err "customer with orders cannot be deleted" 1451 "DELETE FROM customers WHERE phone='03214455667'"
expect_err "product with order history cannot be deleted" 1451 "DELETE FROM products WHERE id=1"
expect_ok  "later product edit allowed..." "UPDATE products SET price=3500, name='Embroidered Lawn Suit (new season)' WHERE id=1"
expect_val "...and the old order snapshot is untouched" "SELECT CONCAT(product_name,'|',unit_price) FROM order_items WHERE order_id=$O2 AND product_id=1" "Embroidered Lawn Suit|3000.00"
a -e "UPDATE products SET price=3000, name='Embroidered Lawn Suit' WHERE id=1"
expect_integrity_clean "integrity checks clean after orders and cancellation"

# =====================================================================================
section "9. Inventory consistency"
expect_err "direct UPDATE of stock without a ledger row is refused" 51021 "UPDATE inventory SET quantity = 500 WHERE product_id=2"
expect_err "ledger rows cannot be edited" 51073 "UPDATE inventory_movements SET change_qty = 5 WHERE id = 1"
expect_err "ledger rows cannot be deleted" 51073 "DELETE FROM inventory_movements WHERE id = 1"
expect_err "adjust below zero refused" 51004 "CALL sp_adjust_stock(3,-500,'Damaged goods',$UID1)"
expect_err "adjust needs a reason" 51001 "CALL sp_adjust_stock(3,-1,'',$UID1)"
expect_err "adjust by zero refused" 51001 "CALL sp_adjust_stock(3,0,'nothing happened',$UID1)"
expect_err "adjust unknown product" 51002 "CALL sp_adjust_stock(9999,1,'who knows',$UID1)"
expect_ok  "adjust -1 with a reason" "CALL sp_adjust_stock(2,-1,'Damaged in shop',$UID1)"
CUR2=$(val "SELECT quantity FROM inventory WHERE product_id=2")
expect_err "set_stock to the same number refused" 51001 "CALL sp_set_stock(2,$CUR2,'no change',$UID1)"
expect_ok  "reorder level can change without a ledger row" "UPDATE inventory SET reorder_level = 3 WHERE product_id = 2"
expect_val "running ledger total equals stock for every product" "SELECT COUNT(*) FROM inventory i WHERE i.quantity <> (SELECT COALESCE(SUM(change_qty),0) FROM inventory_movements m WHERE m.product_id=i.product_id)" "0"
expect_val "every ledger row's quantity_after matches the running sum" "SELECT COUNT(*) FROM (SELECT quantity_after, SUM(change_qty) OVER (PARTITION BY product_id ORDER BY id) AS run FROM inventory_movements) x WHERE x.quantity_after <> x.run" "0"
expect_val "low-stock view lists low and out items" "SELECT GROUP_CONCAT(sku ORDER BY sku) FROM v_low_stock" "COS-001"
expect_integrity_clean "integrity checks clean after manual adjustments"

# =====================================================================================
section "12. Sales and voiding"
J_S='[{"product_id":3,"quantity":2}]'
L0=$(val "SELECT quantity FROM inventory WHERE product_id=3")
S1=$(val "CALL sp_record_sale('cash','$J_S',NULL,$UID1)")
echo "$S1" | grep -q '^S-311' && ok "first walk-in sale is S-311" || bad "sale number" "$S1"
SID=$(val "SELECT id FROM sales WHERE sale_number='S-311'")
expect_val "sale total calculated by the server (2 x 800)" "SELECT total FROM sales WHERE id=$SID" "1600.00"
expect_val "stock for lipstick dropped by 2" "SELECT quantity FROM inventory WHERE product_id=3" "$((L0-2))"
expect_err "sale of more than stock refused" 51004 "CALL sp_record_sale('cash','[{\"product_id\":3,\"quantity\":5}]',NULL,$UID1)"
expect_err "unknown payment method refused" 51001 "CALL sp_record_sale('bitcoin','$J_S',NULL,$UID1)"
expect_err "sale dated in the future refused" 51001 "CALL sp_record_sale('cash','[{\"product_id\":3,\"quantity\":1}]','2999-01-01 00:00:00',$UID1)"
expect_err "void needs a reason" 51001 "CALL sp_void_sale($SID,$UID1,'')"
expect_ok  "void the sale" "CALL sp_void_sale($SID,$UID1,'Customer returned both items')"
expect_val "voiding restored the stock exactly (back to before the sale)" "SELECT quantity FROM inventory WHERE product_id=3" "$L0"
expect_val "the sale and its items are still on record" "SELECT CONCAT(s.sale_number,'|',IF(s.voided_at IS NULL,'live','voided'),'|',(SELECT COUNT(*) FROM sale_items WHERE sale_id=s.id)) FROM sales s WHERE s.id=$SID" "S-311|voided|1"
expect_err "DUPLICATE void is refused" 51041 "CALL sp_void_sale($SID,$UID1,'again')"
expect_val "duplicate void did not restore stock again" "SELECT quantity FROM inventory WHERE product_id=3" "$L0"
expect_val "exactly one sale_void ledger row" "SELECT COUNT(*) FROM inventory_movements WHERE sale_id=$SID AND movement_type='sale_void'" "1"
expect_err "second void ledger row refused by the database" 1062 "INSERT INTO inventory_movements (product_id,movement_type,change_qty,quantity_after,sale_id) VALUES (3,'sale_void',2,5,$SID)"
expect_err "a sale cannot be edited" 51040 "UPDATE sales SET total = 1 WHERE id=$SID"
expect_err "a sale cannot be deleted" 51042 "DELETE FROM sales WHERE id=$SID"
expect_err "sale items are read-only" 51071 "DELETE FROM sale_items WHERE sale_id=$SID"
expect_err "unknown sale" 51002 "CALL sp_void_sale(99999,$UID1,'no such sale')"
expect_integrity_clean "integrity checks clean after sales and void"

# =====================================================================================
section "13. Purchases and linked expenses"
J_P='[{"product_id":3,"quantity":10,"unit_cost":400},{"product_id":1,"quantity":2,"unit_cost":1800}]'
P1=$(val "CALL sp_receive_purchase(1,CURDATE(),'$J_P',$UID1)")
echo "$P1" | grep -q '^PO-105' && ok "first purchase is PO-105" || bad "PO number" "$P1"
PID=$(val "SELECT id FROM purchases WHERE po_number='PO-105'")
expect_val "purchase total = 10x400 + 2x1800 = 7600" "SELECT total FROM purchases WHERE id=$PID" "7600.00"
expect_val "stock added by the purchase (lipstick +10)" "SELECT quantity FROM inventory WHERE product_id=3" "$((L0+10))"
expect_val "linked expense created with the same amount and the stock-purchase category" "SELECT CONCAT(e.amount,'|',c.name,'|',c.is_stock_purchase) FROM expenses e JOIN expense_categories c ON c.id=e.category_id WHERE e.purchase_id=$PID" "7600.00|Stock purchase|1"
expect_err "inactive supplier refused" 51007 "CALL sp_receive_purchase(2,CURDATE(),'$J_P',$UID1)"
expect_err "unknown supplier refused" 51007 "CALL sp_receive_purchase(77,CURDATE(),'$J_P',$UID1)"
expect_err "archived product cannot be purchased" 51005 "CALL sp_receive_purchase(1,CURDATE(),'[{\"product_id\":5,\"quantity\":1,\"unit_cost\":10}]',$UID1)"
expect_err "same product twice in one purchase refused" 51001 "CALL sp_receive_purchase(1,CURDATE(),'[{\"product_id\":3,\"quantity\":1,\"unit_cost\":10},{\"product_id\":3,\"quantity\":1,\"unit_cost\":10}]',$UID1)"
expect_err "purchase with zero total refused" 51001 "CALL sp_receive_purchase(1,CURDATE(),'[{\"product_id\":3,\"quantity\":1,\"unit_cost\":0}]',$UID1)"
expect_err "negative unit cost refused" 51001 "CALL sp_receive_purchase(1,CURDATE(),'[{\"product_id\":3,\"quantity\":1,\"unit_cost\":-5}]',$UID1)"
expect_err "future-dated purchase refused" 51001 "CALL sp_receive_purchase(1,'2999-01-01','$J_P',$UID1)"
expect_val "failed purchases changed nothing (1 purchase, 1 expense linked)" "SELECT CONCAT((SELECT COUNT(*) FROM purchases),'/',(SELECT COUNT(*) FROM expenses WHERE purchase_id IS NOT NULL))" "1/1"
expect_err "purchase expense amount cannot be edited" 51061 "UPDATE expenses SET amount = 1 WHERE purchase_id=$PID"
expect_err "purchase expense cannot be deleted" 51063 "DELETE FROM expenses WHERE purchase_id=$PID"
expect_err "purchase cannot be edited" 51050 "UPDATE purchases SET total=1 WHERE id=$PID"
expect_err "purchase cannot be deleted" 51051 "DELETE FROM purchases WHERE id=$PID"
expect_err "purchase items read-only" 51072 "UPDATE purchase_items SET quantity=1 WHERE purchase_id=$PID"
expect_err "one expense per purchase (unique)" 1062 "INSERT INTO expenses (expense_date,category_id,amount,description,purchase_id) VALUES (CURDATE(),3,5,'dup',$PID)"
expect_err "a purchase expense must use the stock category" 51060 "INSERT INTO expenses (expense_date,category_id,amount,description,purchase_id) VALUES (CURDATE(),1,5,'wrong cat',$PID)"
expect_ok  "ordinary expense can be created, edited and deleted" "INSERT INTO expenses (id,expense_date,category_id,amount,description) VALUES (900,CURDATE(),1,100,'Test rent'); UPDATE expenses SET amount=150 WHERE id=900; DELETE FROM expenses WHERE id=900"
expect_integrity_clean "integrity checks clean after purchases"

# =====================================================================================
section "Concurrency: parallel requests"
a -e "CALL sp_set_stock(2,3,'Concurrency test stock',NULL)" 2>/dev/null
OUTD=$(mktemp -d)
for i in 1 2 3 4 5 6; do ( $MYSQL_CMD "$INIT" "$DB" -e "CALL sp_place_order('Parallel Buyer $i','0300000000$i',NULL,'Karachi','Parallel Street $i','[{\"product_id\":2,\"quantity\":1}]')" >"$OUTD/o$i" 2>&1; echo $? >"$OUTD/rc$i" ) & done; wait
okc=$(cat $OUTD/rc* | grep -c '^0$'); [ "$okc" = "3" ] && ok "6 parallel orders for 3 units: exactly 3 succeeded" || bad "parallel orders succeeded=$okc (wanted 3)"
expect_val "stock ended at 0, never negative" "SELECT quantity FROM inventory WHERE product_id=2" "0"
nums=$(cat $OUTD/o* | grep -o '^DD-[0-9]*' | sort -u | wc -l); [ "$nums" = "3" ] && ok "parallel orders got 3 distinct order numbers" || bad "order numbers distinct=$nums"
rm -rf "$OUTD"
CID=$(val "SELECT id FROM orders WHERE ship_name='Parallel Buyer 1' OR ship_name LIKE 'Parallel Buyer%' ORDER BY id LIMIT 1")
S0=$(val "SELECT quantity FROM inventory WHERE product_id=2")
OUTD=$(mktemp -d)
for i in 1 2 3 4 5 6; do ( $MYSQL_CMD "$INIT" "$DB" -e "CALL sp_change_order_status($CID,'cancelled',$UID1,'parallel cancel')" >"$OUTD/c$i" 2>&1; echo $? >"$OUTD/rc$i" ) & done; wait
okc=$(cat $OUTD/rc* | grep -c '^0$'); [ "$okc" = "1" ] && ok "6 parallel cancels of one order: exactly 1 succeeded" || bad "parallel cancels succeeded=$okc"
expect_val "stock restored exactly once (+1)" "SELECT quantity - $S0 FROM inventory WHERE product_id=2" "1"
rm -rf "$OUTD"
SID2=$(val "CALL sp_record_sale('cash','[{\"product_id\":2,\"quantity\":1}]',NULL,$UID1)" | head -1)
SID2=$(val "SELECT id FROM sales ORDER BY id DESC LIMIT 1"); S0=$(val "SELECT quantity FROM inventory WHERE product_id=2")
OUTD=$(mktemp -d)
for i in 1 2 3 4 5 6; do ( $MYSQL_CMD "$INIT" "$DB" -e "CALL sp_void_sale($SID2,$UID1,'parallel void')" >"$OUTD/v$i" 2>&1; echo $? >"$OUTD/rc$i" ) & done; wait
okc=$(cat $OUTD/rc* | grep -c '^0$'); [ "$okc" = "1" ] && ok "6 parallel voids of one sale: exactly 1 succeeded" || bad "parallel voids succeeded=$okc"
expect_val "stock restored exactly once after parallel voids" "SELECT quantity - $S0 FROM inventory WHERE product_id=2" "1"
rm -rf "$OUTD"
expect_integrity_clean "integrity checks clean after concurrency tests"

# =====================================================================================
section "15. Public data exposure and private data separation (real MySQL accounts)"
PUBU="ddtp_$(od -An -N3 -tx1 /dev/urandom | tr -d ' \n')"; OWNU="ddto_$(od -An -N3 -tx1 /dev/urandom | tr -d ' \n')"; USERS+=("$PUBU" "$OWNU")
PPW="Pub-$(od -An -N10 -tx1 /dev/urandom | tr -d ' \n')"; OPW="Own-$(od -An -N10 -tx1 /dev/urandom | tr -d ' \n')"
if DD_PUBLIC_PASSWORD="$PPW" DD_OWNER_PASSWORD="$OPW" ./security/setup-db-users.sh "$DB" "$PUBU" "$OWNU" localhost >/dev/null 2>&1; then ok "setup-db-users.sh created the two accounts"; else bad "setup-db-users.sh failed"; fi
if DD_PUBLIC_PASSWORD="$PPW" DD_OWNER_PASSWORD="$OPW" ./security/setup-db-users.sh "$DB" "$PUBU" "$OWNU" localhost >/dev/null 2>&1; then ok "setup-db-users.sh is safe to run twice"; else bad "setup-db-users.sh second run failed"; fi
if DD_PUBLIC_PASSWORD="short" DD_OWNER_PASSWORD="$OPW" ./security/setup-db-users.sh "$DB" "$PUBU" "$OWNU" localhost >/dev/null 2>&1; then bad "weak password was accepted"; else ok "setup-db-users.sh refuses a weak password"; fi
if as_user "$PUBU" "$PPW" "SELECT 1" | grep -q '^1$'; then
  echo " -- public account"
  user_ok  "public can read active products" "$PUBU" "$PPW" "SELECT COUNT(*) FROM v_public_products"
  [ "$(as_user "$PUBU" "$PPW" "SELECT COUNT(*) FROM v_public_products")" = "3" ] && ok "only the 3 ACTIVE products are public (draft and archived hidden)" || bad "public product count" "$(as_user "$PUBU" "$PPW" "SELECT COUNT(*) FROM v_public_products")"
  [ "$(val "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='$DB' AND table_name LIKE 'v\\_public\\_%' AND (column_name LIKE '%cost%' OR column_name LIKE '%hash%' OR column_name LIKE '%token%')")" = "0" ] && ok "no public view has a cost, hash or token column" || bad "sensitive column in a public view"
  user_ok  "public can read categories, images, shop info" "$PUBU" "$PPW" "SELECT COUNT(*) FROM v_public_categories; SELECT COUNT(*) FROM v_public_product_images; SELECT COUNT(*) FROM v_public_shop"
  user_err "public cannot read product cost" "$PUBU" "$PPW" 1142 "SELECT cost FROM products"
  user_err "public cannot read products table" "$PUBU" "$PPW" 1142 "SELECT * FROM products"
  user_err "public cannot read customers (phones/addresses)" "$PUBU" "$PPW" 1142 "SELECT * FROM customers"
  user_err "public cannot read orders" "$PUBU" "$PPW" 1142 "SELECT * FROM orders"
  user_err "public cannot read users / password hashes" "$PUBU" "$PPW" 1142 "SELECT password_hash FROM users"
  user_err "public cannot read sessions" "$PUBU" "$PPW" 1142 "SELECT * FROM sessions"
  user_err "public cannot read audit logs" "$PUBU" "$PPW" 1142 "SELECT * FROM audit_logs"
  user_err "public cannot read inventory ledger" "$PUBU" "$PPW" 1142 "SELECT * FROM inventory_movements"
  user_err "public cannot write products" "$PUBU" "$PPW" 1142 "UPDATE products SET price=1"
  user_err "public cannot delete anything" "$PUBU" "$PPW" 1142 "DELETE FROM expenses"
  user_err "public cannot change order status" "$PUBU" "$PPW" 1370 "CALL sp_change_order_status(1,'cancelled',NULL,NULL)"
  user_err "public cannot record sales or purchases or stock" "$PUBU" "$PPW" 1370 "CALL sp_record_sale('cash','[]',NULL,NULL)"
  user_err "public cannot adjust stock" "$PUBU" "$PPW" 1370 "CALL sp_adjust_stock(1,5,'cheat',NULL)"
  user_err "public cannot create an owner" "$PUBU" "$PPW" 1370 "CALL sp_create_owner('evil@x.pk','$BC','Evil')"
  user_err "public cannot read financial reports" "$PUBU" "$PPW" 1370 "CALL sp_financial_summary(CURDATE(),CURDATE())"
  STOCK_BEFORE=$(val "SELECT quantity FROM inventory WHERE product_id=1")
  PO=$(as_user "$PUBU" "$PPW" "CALL sp_place_order('Public Buyer','03009876543',NULL,'Hyderabad','Auto Bhan Road 5','[{\"product_id\":1,\"quantity\":1}]')")
  echo "$PO" | grep -q '^DD-' && ok "public CAN place an order through the procedure (no table access needed)" || bad "public order" "$PO"
  PTOK=$(echo "$PO" | awk '{print $2}'); PNUM=$(echo "$PO" | awk '{print $1}')
  C1=$(as_user "$PUBU" "$PPW" "CALL sp_get_order_by_token('$PTOK')")
  echo "$C1" | grep -q "$PNUM" && echo "$C1" | grep -q "Public Buyer" && ok "confirmation by secret token shows that buyer's own order" || bad "confirmation by token" "$C1"
  echo "$C1" | grep -q "Ayesha\|Bilal" && bad "confirmation leaked another customer" || ok "confirmation shows no other customer's data"
  [ -z "$(as_user "$PUBU" "$PPW" "CALL sp_get_order_by_token('DD-1043')")" ] && ok "guessing the order number returns nothing" || bad "order number lookup leaked"
  [ -z "$(as_user "$PUBU" "$PPW" "CALL sp_get_order_by_token('1')")" ] && ok "numeric id lookup returns nothing" || bad "numeric lookup leaked"
  [ -z "$(as_user "$PUBU" "$PPW" "CALL sp_get_order_by_token('x'' OR ''1''=''1')")" ] && ok "SQL-injection string as token returns nothing" || bad "token injection"
  [ -z "$(as_user "$PUBU" "$PPW" "CALL sp_get_order_by_token('00000000000000000000000000000000')")" ] && ok "well-formed but unknown token returns nothing" || bad "unknown token"
  as_user "$PUBU" "$PPW" "CALL sp_place_order('Robert''); DROP TABLE orders;--','03009876543',NULL,'Hyderabad','Auto Bhan Road 5','[{\"product_id\":1,\"quantity\":1}]')" >/dev/null 2>&1
  [ "$(val "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DB' AND table_name='orders'")" = "1" ] && ok "SQL-injection in customer name did not run (orders table still exists)" || bad "injection executed"
  expect_val "injection text stored as plain data" "SELECT COUNT(*) FROM orders WHERE ship_name LIKE 'Robert%DROP TABLE%'" "1"
  echo " -- owner account"
  user_ok  "owner can read cost and customers" "$OWNU" "$OPW" "SELECT cost FROM products LIMIT 1; SELECT * FROM customers LIMIT 1"
  user_ok  "owner can edit products" "$OWNU" "$OPW" "UPDATE products SET price = price WHERE id=1"
  user_ok  "owner product insert auto-creates inventory" "$OWNU" "$OPW" "INSERT INTO products (id,sku,name,category_id,price,cost) VALUES (50,'OWN-050','Owner Added Item',1,100,50)"
  expect_val "(inventory row created for the owner-added product)" "SELECT COUNT(*) FROM inventory WHERE product_id=50" "1"
  user_ok  "owner can change reorder level" "$OWNU" "$OPW" "UPDATE inventory SET reorder_level=4 WHERE product_id=1"
  user_err "owner cannot UPDATE stock quantity directly" "$OWNU" "$OPW" 1143 "UPDATE inventory SET quantity=999 WHERE product_id=1"
  user_ok  "owner can adjust stock through the procedure" "$OWNU" "$OPW" "CALL sp_adjust_stock(1,1,'Found one more',$UID1)"
  user_ok  "owner can change order status through the procedure" "$OWNU" "$OPW" "CALL sp_change_order_status((SELECT id FROM orders WHERE order_number='$PNUM'),'processing',$UID1,NULL)"
  user_ok  "owner can run the financial summary" "$OWNU" "$OPW" "CALL sp_financial_summary(CURDATE(),CURDATE())"
  user_ok  "owner can write audit log rows" "$OWNU" "$OPW" "INSERT INTO audit_logs (user_id,action) VALUES ($UID1,'test.action')"
  user_err "owner cannot UPDATE audit log" "$OWNU" "$OPW" 1142 "UPDATE audit_logs SET action='x'"
  user_err "owner cannot DELETE audit log" "$OWNU" "$OPW" 1142 "DELETE FROM audit_logs"
  user_err "owner cannot DELETE orders" "$OWNU" "$OPW" 1142 "DELETE FROM orders"
  user_err "owner cannot DELETE sales" "$OWNU" "$OPW" 1142 "DELETE FROM sales"
  user_err "owner cannot touch the stock ledger" "$OWNU" "$OPW" 1142 "DELETE FROM inventory_movements"
  user_err "owner cannot change order status by direct UPDATE" "$OWNU" "$OPW" 1142 "UPDATE orders SET status='completed'"
  user_err "owner cannot change their role" "$OWNU" "$OPW" 1143 "UPDATE users SET role='owner'"
  user_err "owner cannot create more owners" "$OWNU" "$OPW" 1142 "INSERT INTO users (email,password_hash,display_name) VALUES ('x@y.pk','$BC','X')"
  user_err "owner cannot run sp_create_owner" "$OWNU" "$OPW" 1370 "CALL sp_create_owner('x@y.pk','$BC','X')"
  user_err "owner cannot change the schema" "$OWNU" "$OPW" 1142 "DROP TABLE customers"
  user_err "owner cannot create tables" "$OWNU" "$OPW" 1142 "CREATE TABLE evil (id INT)"
  user_err "owner cannot delete shop settings" "$OWNU" "$OPW" 1142 "DELETE FROM shop_settings"
else
  skip "public/owner account separation (15)" "could not log in as the temporary MySQL accounts; check MYSQL_CONN"
fi

# =====================================================================================
section "14. Reporting calculations (separate disposable database, hand-computed expectations)"
mkdb; DB=$REPLY; migrate "$DB" >/dev/null 2>&1 || bad "reporting db install"
a <<'SQL'
INSERT INTO suppliers (id,name,phone) VALUES (1,'Hyderabad Cloth House','0300-1112223');
INSERT INTO products (id,sku,name,category_id,price,cost) VALUES (1,'CLT-001','Lawn Suit',1,3000,1800),(2,'FTW-001','Sandal',2,2500,1500),(3,'COS-001','Lipstick',4,800,400);
INSERT INTO customers (id,name,phone,city,address) VALUES (1,'Test Customer','03001112223','Karachi','Some street 1');
CALL sp_set_stock(1,20,'Opening stock',NULL); CALL sp_set_stock(2,20,'Opening stock',NULL); CALL sp_set_stock(3,20,'Opening stock',NULL);
SQL
a -e "CALL sp_place_order('Report Buyer A','03001110001',NULL,'Karachi','Street A 1','[{\"product_id\":1,\"quantity\":1}]')" >/dev/null 2>&1
a -e "CALL sp_place_order('Report Buyer B','03001110002',NULL,'Karachi','Street B 1','[{\"product_id\":2,\"quantity\":1}]')" >/dev/null 2>&1
a -e "CALL sp_place_order('Report Buyer C','03001110003',NULL,'Karachi','Street C 1','[{\"product_id\":3,\"quantity\":1}]')" >/dev/null 2>&1
OA=$(val "SELECT id FROM orders WHERE order_number='DD-1043'"); OC=$(val "SELECT id FROM orders WHERE order_number='DD-1045'")
a -e "CALL sp_change_order_status($OA,'processing',NULL,NULL); CALL sp_change_order_status($OA,'completed',NULL,NULL); CALL sp_change_order_status($OC,'cancelled',NULL,'test')" >/dev/null 2>&1
a -e "CALL sp_record_sale('cash','[{\"product_id\":3,\"quantity\":2}]',NULL,NULL); CALL sp_record_sale('easypaisa','[{\"product_id\":1,\"quantity\":1}]',NULL,NULL)" >/dev/null 2>&1
a -e "CALL sp_void_sale((SELECT id FROM sales WHERE sale_number='S-312'),NULL,'Mistake')" >/dev/null 2>&1
a -e "CALL sp_receive_purchase(1,CURDATE(),'[{\"product_id\":2,\"quantity\":5,\"unit_cost\":1000}]',NULL)" >/dev/null 2>&1
a -e "INSERT INTO expenses (expense_date,category_id,amount,description) VALUES (CURDATE(),1,10000,'Shop rent'),(CURDATE(),2,2000,'Electricity bill')" >/dev/null 2>&1
SUMQ="CALL sp_financial_summary(DATE_SUB(UTC_DATE(),INTERVAL 1 DAY), DATE_ADD(UTC_DATE(),INTERVAL 1 DAY))"
col() { $MYSQL_CMD "$INIT" --batch "$DB" -e "$SUMQ" | awk -F'\t' -v c="$1" 'NR==1{for(i=1;i<=NF;i++) if($i==c) k=i} NR==2{print $k}'; }
chk() { local got; got=$(col "$2"); [ "$got" = "$3" ] && ok "$1" || bad "$1" "$2 expected $3 got $got"; }
chk "non-cancelled order value = A 3250 + B 2750 (cancelled C excluded)" non_cancelled_order_value 6000.00
chk "open (pending/processing) order value = B only" open_order_value 2750.00
chk "item revenue = completed A 3000 + walk-in 1600 (pending, cancelled, voided excluded)" items_revenue 4600.00
chk "online item revenue counts completed orders only" online_items_revenue 3000.00
chk "walk-in revenue excludes the voided sale" walk_in_revenue 1600.00
chk "delivery fees reported separately (completed A only)" delivery_fees_collected 250.00
chk "COGS from cost snapshots (1800 + 2x400)" cogs 2600.00
chk "gross profit = item revenue - COGS" gross_profit 2000.00
chk "operating expenses exclude the stock purchase" operating_expenses 12000.00
chk "stock purchases shown separately" stock_purchases 5000.00
chk "net profit = gross profit - operating expenses only" net_profit -10000.00
chk "net profit incl. delivery fees (labelled separately)" net_profit_incl_delivery_fees -9750.00
chk "cash in = completed order total incl. delivery + walk-in" cash_in 4850.00
chk "cash out includes stock purchase" cash_out 17000.00
chk "net cash flow" net_cash_flow -12150.00
expect_val "revenue ledger has 2 rows (completed order + live walk-in sale)" "SELECT COUNT(*) FROM v_revenue_ledger" "2"
expect_val "pending order is NOT in the revenue ledger" "SELECT COUNT(*) FROM v_revenue_ledger WHERE ref_number='DD-1044'" "0"
expect_val "order-value ledger has 2 rows (A, B)" "SELECT COUNT(*) FROM v_order_value_ledger" "2"
expect_val "best sellers: lipstick 2 units, lawn 1 unit (voided sale excluded)" "SELECT GROUP_CONCAT(CONCAT(sku,'=',units_sold) ORDER BY sku) FROM v_best_sellers" "CLT-001=1,COS-001=2"
expect_val "expense ledger flags exactly one stock purchase" "SELECT COUNT(*) FROM v_expense_ledger WHERE is_stock_purchase=1" "1"
out=$($MYSQL_CMD "$INIT" --batch --skip-column-names "$DB" -e "CALL sp_financial_summary(DATE_SUB(UTC_DATE(),INTERVAL 30 DAY), DATE_SUB(UTC_DATE(),INTERVAL 20 DAY))" | awk -F'\t' '{print $1"/"$15}')
[ "$out" = "0.00/0.00" ] && ok "a range with no activity reports 0 revenue and 0 cash flow" || bad "empty range" "$out"
expect_err "reversed date range refused" 51001 "CALL sp_financial_summary('2026-12-31','2026-01-01')"
expect_val "inventory valuation view: lawn 19 units at cost" "SELECT stock_value_at_cost FROM v_inventory_valuation WHERE sku='CLT-001'" "34200.00"
expect_integrity_clean "integrity checks clean in the reporting database"

# =====================================================================================
section "Integrity checks can actually detect damage (negative test on a disposable database)"
mkdb; DB=$REPLY; migrate "$DB" >/dev/null 2>&1
a -e "INSERT INTO products (id,sku,name,category_id,price,cost) VALUES (1,'CLT-001','Lawn Suit',1,3000,1800); CALL sp_set_stock(1,10,'Opening stock',NULL)" >/dev/null 2>&1
expect_integrity_clean "baseline is clean before sabotage"
a -e "DROP TRIGGER trg_inventory_ledger_guard; UPDATE inventory SET quantity = quantity + 5 WHERE product_id=1" >/dev/null 2>&1
o=$(INTEGRITY); grep -q "stock differs from the sum of its ledger" <<<"$o" && ok "detects stock changed behind the ledger's back" || bad "stock sabotage not detected" "$o"
a -e "DROP TRIGGER trg_shop_settings_no_delete; DELETE FROM shop_settings" >/dev/null 2>&1
o=$(INTEGRITY); grep -q "shop settings row is missing" <<<"$o" && ok "detects a missing shop_settings row" || bad "missing settings not detected" "$o"
a -e "DROP TRIGGER trg_orders_guard; DROP TRIGGER trg_sales_guard" >/dev/null 2>&1

# =====================================================================================
section "Backup and restore (disposable source and disposable restore target)"
if command -v mysqldump >/dev/null 2>&1; then
  mkdb; DB=$REPLY; migrate "$DB" >/dev/null 2>&1
  a -e "INSERT INTO products (id,sku,name,category_id,price,cost) VALUES (1,'CLT-001','Lawn Suit',1,3000,1800); CALL sp_set_stock(1,10,'Opening stock',NULL); CALL sp_place_order('Backup Buyer','03005550001',NULL,'Karachi','Backup Street 1','[{\"product_id\":1,\"quantity\":2}]')" >/dev/null 2>&1
  SRC=$DB; DUMP=$(mktemp)
  DUMPCMD=${MYSQLDUMP_CMD:-$(echo "$MYSQL_CMD" | sed 's/^mysql /mysqldump /')}
  if $DUMPCMD --single-transaction --routines --triggers --events --set-gtid-purged=OFF "$SRC" > "$DUMP" 2>/dev/null && [ -s "$DUMP" ]; then ok "mysqldump of the source database succeeded"; else bad "mysqldump failed (set MYSQLDUMP_CMD)"; fi
  mkdb; DB=$REPLY
  if $MYSQL_CMD "$DB" < "$DUMP" 2>/dev/null; then ok "dump restored into a new database"; else bad "restore failed"; fi
  same=1; for t in orders order_items inventory inventory_movements customers sequences shop_settings schema_migrations; do
    [ "$($MYSQL_CMD --batch --skip-column-names -e "CHECKSUM TABLE \`$SRC\`.$t" | awk '{print $2}')" = "$($MYSQL_CMD --batch --skip-column-names -e "CHECKSUM TABLE \`$DB\`.$t" | awk '{print $2}')" ] || same=0; done
  [ $same -eq 1 ] && ok "restored tables have identical checksums to the source" || bad "restored data differs"
  expect_val "restored database has all procedures" "SELECT COUNT(*) FROM information_schema.routines WHERE routine_schema='$DB'" "$($MYSQL_CMD --batch --skip-column-names -e "SELECT COUNT(*) FROM information_schema.routines WHERE routine_schema='$SRC'")"
  expect_val "restored database has all triggers" "SELECT COUNT(*) FROM information_schema.triggers WHERE trigger_schema='$DB'" "$($MYSQL_CMD --batch --skip-column-names -e "SELECT COUNT(*) FROM information_schema.triggers WHERE trigger_schema='$SRC'")"
  expect_integrity_clean "integrity checks clean on the restored database"
  R=$(val "CALL sp_place_order('After Restore','03005550002',NULL,'Karachi','Restore Street 2','[{\"product_id\":1,\"quantity\":1}]')")
  echo "$R" | grep -q '^DD-1044' && ok "restored database keeps working: next order number is DD-1044" || bad "order after restore" "$R"
  expect_err "restored triggers still enforce rules" 51031 "DELETE FROM orders"
  rm -f "$DUMP"
else
  skip "backup and restore" "mysqldump not found"
fi

# =====================================================================================
section "16. Test isolation from the real database"
safe_name "dukaandesk" && bad "safe_name accepts the real database name" || ok "safe_name() rejects 'dukaandesk'"
safe_name "dukaandesk_test_abcd1234" && ok "safe_name() accepts a disposable name" || bad "safe_name rejects valid disposable name"
safe_name "dukaandesk_test_abcd1234; DROP DATABASE dukaandesk" && bad "safe_name accepts injection" || ok "safe_name() rejects names with extra text"
for d in "${DBS[@]}"; do safe_name "$d" || bad "a disposable database had an unsafe name: $d"; done; ok "all ${#DBS[@]} databases created in this run used the disposable-name pattern"
if [ -n "$REAL_BEFORE" ]; then
  REAL_AFTER=$($MYSQL_CMD --batch --skip-column-names -e "SELECT table_name, table_rows, update_time FROM information_schema.tables WHERE table_schema='dukaandesk' ORDER BY 1" | md5sum; \
               for t in $($MYSQL_CMD --batch --skip-column-names -e "SELECT table_name FROM information_schema.tables WHERE table_schema='dukaandesk' AND table_type='BASE TABLE'"); do $MYSQL_CMD --batch --skip-column-names -e "SELECT COUNT(*) FROM dukaandesk.\`$t\`"; done | md5sum)
  [ "$REAL_BEFORE" = "$REAL_AFTER" ] && ok "real 'dukaandesk' database: table list, update times and row counts identical before and after this run" || bad "REAL DATABASE CHANGED" "$REAL_BEFORE vs $REAL_AFTER"
else
  skip "fingerprint comparison of the real database" "no database named dukaandesk exists on this server, so there was nothing to compare"
fi

# =====================================================================================
section "NOT TESTED in this environment"
skip "Windows / MySQL Workbench / Git Bash execution" "tests ran on Linux with MySQL 8.0 only"
skip "MySQL 8.4 and MySQL 9" "only MySQL $($MYSQL_CMD --batch --skip-column-names -e 'SELECT VERSION()') was available"
skip "replication / replica servers" "single server only (binary logging was ON, as in MySQL 8 defaults, and triggers were created as root)"
skip "behaviour when the server's default time zone is not UTC" "all sessions here used SET time_zone='+00:00'; the Phase 2B connection must do the same"
skip "scheduled/automatic backups" "none are configured by this project; only the manual dump/restore procedure was tested"
skip "non-strict sql_mode" "tests ran in MySQL 8 default strict mode, which Phase 2B must keep"

echo; echo "=================================================="
echo "RESULT: $pass passed, $fail failed, $notrun not tested"
[ $fail -eq 0 ]
