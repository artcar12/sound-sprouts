#!/usr/bin/env bash
# Uploads the working tree as a new release and activates it (SPEC 19). Run from the repo root
# after `make build`, by the deploy job in .github/workflows/ci.yml or by hand:
#
#   deploy/push.sh deploy@<host> [release-id]
#
# The release id defaults to <UTC timestamp>-<short commit>, so a re-run never writes into the
# live release. SSH_OPTS passes extra ssh options (the workflow sets the key and known_hosts).
set -euo pipefail

target=${1:?usage: deploy/push.sh <user@host> [release-id]}
id=${2:-$(date -u +%Y%m%dT%H%M%SZ)-$(git rev-parse --short=12 HEAD)}
APP_ROOT=${APP_ROOT:-/opt/sound-sprouts}
SSH_OPTS=${SSH_OPTS:-}
[[ $id =~ ^[A-Za-z0-9._-]+$ ]] || { echo "bad release id: $id" >&2; exit 2; }

cd "$(dirname "$0")/.."
[[ -f web/dist/index.html ]] || { echo "web/dist is not built: run make build" >&2; exit 1; }

echo "uploading release $id to $target"
# shellcheck disable=SC2086 # SSH_OPTS is a list of options
rsync -rlptz --delete --chmod=go-w,Dgo+rx,Fgo+r \
  --filter="merge deploy/rsync-filter" \
  -e "ssh $SSH_OPTS" ./ "$target:$APP_ROOT/releases/$id/"

# shellcheck disable=SC2086
ssh $SSH_OPTS "$target" "$APP_ROOT/releases/$id/deploy/release.sh $id"
