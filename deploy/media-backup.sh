#!/usr/bin/env bash
# Nightly media backup (SPEC 19): rclone sync of the media folder to Linode Object Storage.
# Run by sound-sprouts-media-backup.service as the service user with backup.env loaded.
# Files deleted locally are moved into media-deleted/<date>/ in the bucket rather than
# dropped, so a mistaken delete is recoverable from the backup.
set -euo pipefail

MEDIA_DIR=${MEDIA_DIR:-/var/lib/sound-sprouts/media}
: "${BACKUP_BUCKET:?}" "${BACKUP_ENDPOINT:?}" "${BACKUP_ACCESS_KEY_ID:?}" "${BACKUP_SECRET_ACCESS_KEY:?}"

# rclone reads a remote named "backup" from these variables; no rclone.conf on disk.
export RCLONE_CONFIG_BACKUP_TYPE=s3
export RCLONE_CONFIG_BACKUP_PROVIDER=Linode
export RCLONE_CONFIG_BACKUP_ENDPOINT="$BACKUP_ENDPOINT"
export RCLONE_CONFIG_BACKUP_ACCESS_KEY_ID="$BACKUP_ACCESS_KEY_ID"
export RCLONE_CONFIG_BACKUP_SECRET_ACCESS_KEY="$BACKUP_SECRET_ACCESS_KEY"

mode=${1:-sync}
case "$mode" in
  sync)
    exec rclone sync "$MEDIA_DIR" "backup:$BACKUP_BUCKET/media" \
      --backup-dir "backup:$BACKUP_BUCKET/media-deleted/$(date -u +%Y-%m-%d)" \
      --checksum --stats-one-line --stats 0 -v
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
    echo "usage: $0 [sync|check|restore]" >&2
    exit 2
    ;;
esac
