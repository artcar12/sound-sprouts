#!/usr/bin/env bash
# Installed as /usr/local/sbin/sound-sprouts-restore. Restores the database (Litestream) and
# the media folder (rclone) from Linode Object Storage onto this server (SPEC 19). Run as root
# on a VM prepared with install.sh and with both env files filled in, before any deploy has
# created a database:
#
#   sound-sprouts-restore [--timestamp 2026-11-20T03:00:00Z] [--force] [--enable-backups]
#
# --force           replace an existing database and media folder
# --enable-backups  afterwards, start Litestream and the nightly media backup on THIS server.
#                   Only for a real recovery where this server replaces production. Never for a
#                   restore drill: the drill VM would then replicate into the production backup.
set -euo pipefail

DATA_DIR=/var/lib/sound-sprouts
DB="$DATA_DIR/sound-sprouts.db"
MEDIA="$DATA_DIR/media"
APP_ROOT=/opt/sound-sprouts
BACKUP_ENV=/etc/sound-sprouts/backup.env

timestamp="" force=false enable_backups=false
while (($#)); do
  case "$1" in
    --timestamp) timestamp=${2:?}; shift 2 ;;
    --force) force=true; shift ;;
    --enable-backups) enable_backups=true; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[[ $EUID -eq 0 ]] || { echo "run as root" >&2; exit 1; }
grep -q '^BACKUP_BUCKET=.' "$BACKUP_ENV" || { echo "$BACKUP_ENV is not filled in" >&2; exit 1; }

as_service() {  # runs "$@" as the service user with the backup credentials
  systemd-run --quiet --wait --collect --pipe --uid=sound-sprouts --gid=sound-sprouts \
    -p EnvironmentFile="$BACKUP_ENV" -p WorkingDirectory="$DATA_DIR" -- "$@"
}

echo "== stopping the app and backups"
systemctl stop sound-sprouts.service sound-sprouts-litestream.service \
  sound-sprouts-media-backup.timer 2>/dev/null || true

if [[ -e $DB ]] && ! $force; then
  echo "$DB already exists; pass --force to replace it" >&2
  exit 1
fi
if [[ -n $(ls -A "$MEDIA" 2>/dev/null) ]] && ! $force; then
  echo "$MEDIA is not empty; pass --force to replace it" >&2
  exit 1
fi
if $force; then
  rm -f "$DB" "$DB-wal" "$DB-shm"
  # Litestream 0.5 keeps its local state in .<db name>-litestream beside the database.
  rm -rf "$DATA_DIR/.$(basename "$DB")-litestream"
  rm -f "$DATA_DIR/pre-migrate.db" "$DATA_DIR/pre-migrate.db.part" "$DATA_DIR/pre-migrate.db.failed"
  find "$MEDIA" -mindepth 1 -delete 2>/dev/null || true
fi
install -d -m 0750 -o sound-sprouts -g sound-sprouts "$MEDIA"

echo "== restoring the database"
args=(-config /etc/sound-sprouts/litestream.yml -integrity-check full)
[[ -n $timestamp ]] && args+=(-timestamp "$timestamp")
as_service /usr/bin/litestream restore "${args[@]}" "$DB"

echo "== restoring media"
as_service /usr/local/lib/sound-sprouts/media-backup.sh restore

echo "== restored"
sqlite3 -readonly "$DB" "PRAGMA integrity_check;"
for table in $(sqlite3 -readonly "$DB" \
  "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;"); do
  printf '  %-28s %s rows\n' "$table" "$(sqlite3 -readonly "$DB" "SELECT count(*) FROM \"$table\";")"
done
printf '  %-28s %s files\n' "media/" "$(find "$MEDIA" -type f | wc -l)"

if [[ -L $APP_ROOT/current ]]; then
  echo "== migrating and starting the app on $(readlink "$APP_ROOT/current")"
  systemctl start sound-sprouts-migrate.service
  systemctl restart sound-sprouts.service
else
  echo "== no release yet: deploy one (deploy/push.sh deploy@<this host>), which migrates and starts the app"
fi

if $enable_backups; then
  echo "== enabling backups from this server"
  systemctl enable --now sound-sprouts-litestream.service sound-sprouts-media-backup.timer
else
  echo "== backups stay off on this server (pass --enable-backups only for a real recovery)"
fi
