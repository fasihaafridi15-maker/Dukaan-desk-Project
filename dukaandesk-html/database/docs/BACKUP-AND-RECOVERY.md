# Backup and recovery

**Nothing automatic is configured by this project.** The commands below are a manual procedure. The dump-and-restore round trip was tested on a disposable database (see test report); scheduling, off-machine copies and recovery drills are up to you.

## Make a backup (manual)
    mysqldump -u root -p --single-transaction --routines --triggers --events --set-gtid-purged=OFF dukaandesk > dukaandesk-YYYY-MM-DD.sql
- `--routines --triggers` are essential: the business rules live there.
- Copy the file somewhere other than this computer (another drive, cloud storage). It contains customer names, phones and addresses, so protect it like the database; do not put it in Git.
- Back up before every migration run and before any Phase 2B upgrade.

## Restore into a new database
    mysql -u root -p -e "CREATE DATABASE dukaandesk_restored CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci"
    mysql -u root -p dukaandesk_restored < dukaandesk-YYYY-MM-DD.sql
    mysql -u root -p dukaandesk_restored < checks/integrity-checks.sql      # should print nothing
Check it, then point the app at it (or rename). Do not restore over a live database without first backing it up.

## Notes
- Views and procedures are saved with their creator (`DEFINER`). Restore with the same admin user name on the same server, or the limited accounts will lose access.
- After a restore, re-run `./security/setup-db-users.sh` so the grants match.
- Sessions are in the database; after a restore everyone must log in again (restoring an old dump may also bring back old sessions: delete rows from `sessions` after a restore from an old backup).
- Keep several generations (for example daily for a week, weekly for a month) and test a restore occasionally.
- Point-in-time recovery (binary-log replay) is not set up and was not tested.
