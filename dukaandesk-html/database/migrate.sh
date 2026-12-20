#!/usr/bin/env bash
# DukaanDesk migration runner.
#   ./migrate.sh                 apply every migration not yet applied, to database "dukaandesk"
#   ./migrate.sh --db NAME       use another database (the tests use disposable ones)
#   ./migrate.sh --status        show applied/pending, change nothing
# Connection: set MYSQL_CMD, e.g.  MYSQL_CMD="mysql -u root -p"   (default: "mysql -u root").
# Rules it enforces:
#   * an applied migration is never run again;
#   * if an applied migration file was edited afterwards (checksum differs) it STOPS;
#   * the first failing file stops everything (later files are not attempted).
# Run one copy at a time. MySQL DDL cannot be rolled back: if a file fails halfway, restore
# from a backup (or drop the new database) instead of re-running by hand.
set -euo pipefail
cd "$(dirname "$0")"
DB="dukaandesk"; STATUS_ONLY=0
while [ $# -gt 0 ]; do case "$1" in --db) DB="$2"; shift 2;; --status) STATUS_ONLY=1; shift;; *) echo "Unknown option $1" >&2; exit 2;; esac; done
[[ "$DB" =~ ^[A-Za-z0-9_]{1,64}$ ]] || { echo "Invalid database name" >&2; exit 2; }
MYSQL_CMD=${MYSQL_CMD:-mysql -u root}
sha() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
q()   { $MYSQL_CMD --batch --skip-column-names "$@"; }

if [ $STATUS_ONLY -eq 0 ]; then q -e "CREATE DATABASE IF NOT EXISTS \`$DB\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci"; fi
HAVE_LOG=$(q -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DB' AND table_name='schema_migrations'")
HAVE_SUM=0
if [ "$HAVE_LOG" = "1" ]; then HAVE_SUM=$(q -e "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='$DB' AND table_name='schema_migrations' AND column_name='checksum'"); fi

applied=0; skipped=0
MIG_DIR=${MIGRATIONS_DIR:-migrations}
for f in "$MIG_DIR"/*.sql; do
  v=$(basename "$f" .sql); sum=$(sha "$f")
  is_applied=0
  if [ "$HAVE_LOG" = "1" ]; then is_applied=$(q "$DB" -e "SELECT COUNT(*) FROM schema_migrations WHERE version='$v'"); fi
  if [ "$is_applied" = "1" ]; then
    if [ "$HAVE_SUM" = "1" ]; then
      stored=$(q "$DB" -e "SELECT COALESCE(checksum,'') FROM schema_migrations WHERE version='$v'")
      if [ -n "$stored" ] && [ "$stored" != "$sum" ]; then
        echo "STOP: $v was changed after it was applied. Never edit an applied migration; add a new one." >&2; exit 1; fi
      if [ -z "$stored" ] && [ $STATUS_ONLY -eq 0 ]; then q "$DB" -e "UPDATE schema_migrations SET checksum='$sum' WHERE version='$v'"; fi
    fi
    echo "applied  $v"; skipped=$((skipped+1)); continue
  fi
  if [ $STATUS_ONLY -eq 1 ]; then echo "PENDING  $v"; continue; fi
  echo "applying $v ..."
  # Older files (000-007) contain "USE dukaandesk;"; point them at the chosen database instead.
  sed -e '/^USE dukaandesk;$/d' -e "s/IF NOT EXISTS dukaandesk\$/IF NOT EXISTS \`$DB\`/" "$f" | $MYSQL_CMD --database="$DB"
  HAVE_LOG=1
  HAVE_SUM=$(q -e "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='$DB' AND table_name='schema_migrations' AND column_name='checksum'")
  if [ "$HAVE_SUM" = "1" ]; then q "$DB" -e "UPDATE schema_migrations SET checksum='$sum' WHERE version='$v'"; fi
  applied=$((applied+1))
done
if [ $STATUS_ONLY -eq 0 ]; then
  # files applied before the checksum column existed (000-007) get their checksum recorded now
  if [ "$HAVE_SUM" = "1" ]; then
    for f in "$MIG_DIR"/*.sql; do v=$(basename "$f" .sql); sum=$(sha "$f"); q "$DB" -e "UPDATE schema_migrations SET checksum='$sum' WHERE version='$v' AND checksum IS NULL"; done
  fi
  echo "Done: $applied applied now, $skipped already applied."
fi
