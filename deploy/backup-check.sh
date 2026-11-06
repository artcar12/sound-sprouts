#!/usr/bin/env bash
# Installed as /usr/local/sbin/sound-sprouts-backup-check. Verifies the backups without
# touching the live data (docs/DEPLOY.md, "Backup verification"):
#   - Litestream and the media timer are running and the last media backup succeeded,
#   - the latest database replica restores to a scratch file and passes integrity_check,
#     with per-table row counts next to the live database's,
#   - every media file is in the bucket (rclone check).
# Exits non-zero when any check fails. Run as root.
set -uo pipefail

DATA_DIR=/var/lib/sound-sprouts
DB="$DATA_DIR/sound-sprouts.db"
BACKUP_ENV=/etc/sound-sprouts/backup.env
[[ $EUID -eq 0 ]] || { echo "run as root" >&2; exit 1; }

failed=0
fail() { echo "FAIL: $*"; failed=1; }
ok() { echo "ok:   $*"; }

as_service() {
  systemd-run --quiet --wait --collect --pipe --uid=sound-sprouts --gid=sound-sprouts \
    -p EnvironmentFile="$BACKUP_ENV" -p WorkingDirectory="$DATA_DIR" -- "$@"
}

systemctl is-active --quiet sound-sprouts-litestream.service &&
  ok "litestream running" || fail "sound-sprouts-litestream.service is not running"
systemctl is-active --quiet sound-sprouts-media-backup.timer &&
  ok "media backup timer active" || fail "sound-sprouts-media-backup.timer is not active"
result=$(systemctl show -p Result --value sound-sprouts-media-backup.service)
last=$(systemctl show -p ExecMainExitTimestamp --value sound-sprouts-media-backup.service)
if [[ -z $last ]]; then
  fail "media backup has not run yet"
elif [[ $result == success ]]; then
  ok "last media backup succeeded ($last)"
else
  fail "last media backup: $result ($last); journalctl -u sound-sprouts-media-backup"
fi

scratch=$(mktemp -d "$DATA_DIR/backup-check.XXXXXX")
chown sound-sprouts:sound-sprouts "$scratch"
trap 'rm -rf "$scratch"' EXIT
if as_service /usr/bin/litestream restore -config /etc/sound-sprouts/litestream.yml \
  -integrity-check full -o "$scratch/restored.db" "$DB"; then
  ok "database replica restores and passes integrity_check"
  echo "      table                        live  restored"
  for table in $(sqlite3 -readonly "$DB" \
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;"); do
    printf '      %-28s %5s %9s\n' "$table" \
      "$(sqlite3 -readonly "$DB" "SELECT count(*) FROM \"$table\";")" \
      "$(sqlite3 -readonly "$scratch/restored.db" "SELECT count(*) FROM \"$table\";" 2>/dev/null || echo -)"
  done
else
  fail "litestream restore of the latest replica failed"
fi

if as_service /usr/local/lib/sound-sprouts/media-backup.sh check; then
  ok "every media file is in the bucket"
else
  fail "media differs from the bucket (new files since the last nightly sync are expected)"
fi

exit $failed
