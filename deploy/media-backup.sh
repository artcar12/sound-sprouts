#!/usr/bin/env bash
# Nightly media backup (SPEC 19): rclone sync of the media folder to Linode Object Storage.
# Run by sound-sprouts-media-backup.service as the service user with backup.env loaded.
# Files deleted locally are moved into media-deleted/<date>/ in the bucket rather than
# dropped, so a mistaken delete is recoverable from the backup. After each sync, the date
# folders older than MEDIA_DELETED_DAYS (backup.env, default 90) are deleted, so a deleted
# recording leaves the backups too (SPEC 18, 19; TASK-36). It logs counts only.
#
#   media-backup.sh                 sync, then prune
#   media-backup.sh prune [--dry-run]   prune only; --dry-run says what would go, deletes nothing
set -euo pipefail

MEDIA_DIR=${MEDIA_DIR:-/var/lib/sound-sprouts/media}
: "${BACKUP_BUCKET:?}" "${BACKUP_ENDPOINT:?}" "${BACKUP_ACCESS_KEY_ID:?}" "${BACKUP_SECRET_ACCESS_KEY:?}"

# rclone reads a remote named "backup" from these variables; no rclone.conf on disk.
export RCLONE_CONFIG_BACKUP_TYPE=s3
export RCLONE_CONFIG_BACKUP_PROVIDER=Linode
export RCLONE_CONFIG_BACKUP_ENDPOINT="$BACKUP_ENDPOINT"
export RCLONE_CONFIG_BACKUP_ACCESS_KEY_ID="$BACKUP_ACCESS_KEY_ID"
export RCLONE_CONFIG_BACKUP_SECRET_ACCESS_KEY="$BACKUP_SECRET_ACCESS_KEY"

DELETED="backup:$BACKUP_BUCKET/media-deleted"
days=${MEDIA_DELETED_DAYS:-90}
if ! [[ $days =~ ^[0-9]+$ ]] || ((10#$days < 1)); then
  echo "MEDIA_DELETED_DAYS must be a whole number of days, 1 or more" >&2
  exit 2
fi

# Delete the media-deleted/<YYYY-MM-DD>/ folders dated before the cutoff. The folder's date is
# the day the file left the server; an object's own modification time is the original file's,
# so it can't be used. Folders not named by a date are left alone.
prune() {
  local dry_run=$1 cutoff listing folders=0 files=0 dir n
  cutoff=$(date -u -d "-$days days" +%Y-%m-%d 2>/dev/null || date -u -v-"$days"d +%Y-%m-%d)
  # A missing prefix lists as empty; any other rclone failure stops the run (the unit fails).
  listing=$(rclone lsf --dirs-only "$DELETED")
  while IFS= read -r dir; do
    dir=${dir%/}
    [[ $dir =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || continue
    [[ $dir < $cutoff ]] || continue
    n=$(rclone lsf -R --files-only "$DELETED/$dir" | wc -l)
    folders=$((folders + 1))
    files=$((files + n))
    if [[ $dry_run == no ]]; then
      rclone purge "$DELETED/$dir"
    fi
  done <<<"$listing"
  if [[ $dry_run == no ]]; then
    echo "media-deleted prune: removed $files files in $folders folders older than $days days"
  else
    echo "media-deleted prune (dry run): would remove $files files in $folders folders older than $days days"
  fi
}

mode=${1:-sync}
case "$mode" in
  sync)
    rclone sync "$MEDIA_DIR" "backup:$BACKUP_BUCKET/media" \
      --backup-dir "$DELETED/$(date -u +%Y-%m-%d)" \
      --checksum --stats-one-line --stats 0 -v
    prune no
    ;;
  prune)
    case "${2:-}" in
      "") prune no ;;
      --dry-run) prune yes ;;
      *)
        echo "usage: $0 prune [--dry-run]" >&2
        exit 2
        ;;
    esac
    ;;
  check)
    # Compares the local folder with the bucket; non-zero when they differ.
    exec rclone check "$MEDIA_DIR" "backup:$BACKUP_BUCKET/media" --one-way --checksum
    ;;
  restore)
    # Copies the bucket's media into the (empty) local folder. Used by deploy/restore.sh.
    exec rclone copy "backup:$BACKUP_BUCKET/media" "$MEDIA_DIR" --checksum -v
    ;;
  *)
    echo "usage: $0 [sync|prune [--dry-run]|check|restore]" >&2
    exit 2
    ;;
esac
