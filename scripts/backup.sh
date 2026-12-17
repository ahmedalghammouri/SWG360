#!/usr/bin/env bash
# SWG360 backup for the Hostinger deployment: the database and the uploaded files.
#
#   /opt/swg360/scripts/backup.sh
#
# Writes swg360-db-<stamp>.sql.gz and swg360-uploads-<stamp>.tar.gz to BACKUP_DIR and
# deletes backups older than KEEP_DAYS. Run it daily from root's crontab:
#
#   0 2 * * * /opt/swg360/scripts/backup.sh >> /var/log/swg360-backup.log 2>&1
#
# Restore steps are in docs/deploy/HOSTINGER.md. Keep a copy off the server too.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/swg360}"
BACKUP_DIR="${BACKUP_DIR:-/opt/swg360-backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
STAMP="$(date +%Y%m%d-%H%M)"
DC=(docker compose -f docker-compose.hostinger.yml --env-file .env.hostinger)

umask 077
cd "$APP_DIR"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
# A failed step leaves no half-written file behind.
trap 'rm -f "$BACKUP_DIR"/*.part' EXIT
trap 'echo "$(date -Is) backup FAILED (line $LINENO)" >&2' ERR

db="$BACKUP_DIR/swg360-db-$STAMP.sql.gz"
"${DC[@]}" exec -T postgres sh -c 'pg_dump --clean --if-exists -U "$POSTGRES_USER" -d "$POSTGRES_DB"' | gzip > "$db.part"
# pg_dump ends a complete dump with this line; anything else is a broken backup.
if ! gzip -cd "$db.part" | tail -n 5 | grep -q "PostgreSQL database dump complete"; then
  rm -f "$db.part"
  echo "$(date -Is) backup FAILED: the database dump is incomplete" >&2
  exit 1
fi
mv "$db.part" "$db"

files="$BACKUP_DIR/swg360-uploads-$STAMP.tar.gz"
"${DC[@]}" exec -T api tar -C /repo/apps/api/uploads -czf - . > "$files.part"
gzip -t "$files.part"
mv "$files.part" "$files"

find "$BACKUP_DIR" -maxdepth 1 -name 'swg360-*' -mtime +"$KEEP_DAYS" -delete
echo "$(date -Is) backup ok: $(du -h "$db" | cut -f1) database, $(du -h "$files" | cut -f1) files; $(find "$BACKUP_DIR" -maxdepth 1 -name 'swg360-db-*' | wc -l) daily copies kept in $BACKUP_DIR"
