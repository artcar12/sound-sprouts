#!/usr/bin/env bash
# Activates an uploaded release on the server (SPEC 19). Run as the deploy user by push.sh
# (from GitHub Actions) after rsync has filled releases/<id>:
#
#   /opt/sound-sprouts/releases/<id>/deploy/release.sh <id>
#
# Steps: uv sync the release's venv, switch the `current` symlink, migrate
# (sound-sprouts-migrate.service: snapshot, then alembic upgrade head, skipped when the
# database is already at a newer release's revision), restart sound-sprouts, wait for
# /api/health (which also checks the database schema). If the migration, the restart or the
# health check fails, `current` goes back to the previous release and the service is restarted
# on it. A migration that already ran is not undone: migrations must stay compatible with the
# previous release's code for one deploy, and a half-applied one is undone from the
# pre-migration snapshot by hand (docs/DEPLOY.md).
set -euo pipefail

APP_ROOT=${APP_ROOT:-/opt/sound-sprouts}
HEALTH_URL=${HEALTH_URL:-http://127.0.0.1:8000/api/health}
HEALTH_TRIES=${HEALTH_TRIES:-30}
KEEP_RELEASES=${KEEP_RELEASES:-5}
SERVICE=sound-sprouts.service
MIGRATE=sound-sprouts-migrate.service

id=${1:?usage: release.sh <release id>}
[[ $id =~ ^[A-Za-z0-9._-]+$ ]] || { echo "bad release id: $id" >&2; exit 2; }
release="$APP_ROOT/releases/$id"
[[ -d $release ]] || { echo "no such release: $release" >&2; exit 2; }

log() { printf '[release %s] %s\n' "$id" "$*"; }

# Atomic symlink switch (rename over the old link), portable to the test machine.
point_current_at() {
  ln -sfn "$1" "$APP_ROOT/.current.new"
  python3 -c 'import os, sys; os.replace(sys.argv[1], sys.argv[2])' \
    "$APP_ROOT/.current.new" "$APP_ROOT/current"
}

healthy() {
  local i
  for ((i = 0; i < HEALTH_TRIES; i++)); do
    if curl -fsS --max-time 2 "$HEALTH_URL" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  return 1
}

previous=$(readlink "$APP_ROOT/current" 2>/dev/null || true)

rollback() {
  if [[ -n $previous && $previous != "releases/$id" ]]; then
    log "rolling back to $previous"
    point_current_at "$previous"
    sudo -n systemctl restart "$SERVICE" || true
  else
    log "no previous release to roll back to"
  fi
}

log "installing Python dependencies"
# System Python 3.12 only; no interpreter downloads on the server. --locked fails if
# uv.lock is out of date with pyproject.toml, as in CI.
(cd "$release" && UV_PYTHON_DOWNLOADS=never uv sync --locked --no-dev --python python3.12 --quiet)

log "switching current -> releases/$id"
point_current_at "releases/$id"

log "running migrations"
if ! sudo -n systemctl start "$MIGRATE"; then
  log "migration failed; see: journalctl -u $MIGRATE -n 50"
  rollback
  exit 1
fi

log "restarting $SERVICE"
if ! sudo -n systemctl restart "$SERVICE"; then
  log "restart failed; see: journalctl -u $SERVICE -n 50"
  rollback
  exit 1
fi
if ! healthy; then
  log "health check failed; see: journalctl -u $SERVICE -n 50"
  rollback
  exit 1
fi
log "healthy"

# Keep the newest KEEP_RELEASES releases (by upload time) plus whatever current and the
# previous release point at.
keep_current=$(basename "$(readlink "$APP_ROOT/current")")
keep_previous=$(basename "${previous:-none}")
count=0
while IFS= read -r dir; do
  name=$(basename "$dir")
  count=$((count + 1))
  if ((count > KEEP_RELEASES)) && [[ $name != "$keep_current" && $name != "$keep_previous" ]]; then
    log "pruning release $name"
    rm -rf -- "$dir"
  fi
done < <(ls -1dt "$APP_ROOT"/releases/*/)

log "done"
