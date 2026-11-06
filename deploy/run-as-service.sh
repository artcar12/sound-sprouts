#!/usr/bin/env bash
# Installed as /usr/local/sbin/sound-sprouts-run. Runs a command as the service user, with the
# app's environment, in the current release, the same way the systemd units do. For one-off
# admin commands, for example creating the household and login (SPEC 18):
#
#   sudo sound-sprouts-run .venv/bin/python scripts/seed.py --household "Test" --email a@example.test
#
# A relative command is taken from the current release.
set -euo pipefail
APP_ROOT=${APP_ROOT:-/opt/sound-sprouts}
[[ $EUID -eq 0 ]] || { echo "run with sudo" >&2; exit 1; }
(($#)) || { echo "usage: sound-sprouts-run <command> [args...]" >&2; exit 2; }
cmd=$1; shift
[[ $cmd == /* ]] || cmd="$APP_ROOT/current/$cmd"
io=--pipe
[[ -t 0 && -t 1 ]] && io=--pty
exec systemd-run --quiet --wait --collect "$io" \
  --uid=sound-sprouts --gid=sound-sprouts \
  -p EnvironmentFile=/etc/sound-sprouts/.env \
  -p WorkingDirectory="$APP_ROOT/current" \
  -- "$cmd" "$@"
