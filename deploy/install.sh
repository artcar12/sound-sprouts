#!/usr/bin/env bash
# First install (and re-install after a config change) of a Sound Sprouts server (SPEC 19).
# Ubuntu 24.04 LTS (its python3 is 3.12, which the app requires), x86_64, run as root from a
# copy of this deploy/ folder:
#
#   ./install.sh --hostname sprouts.example.com [--deploy-key "ssh-ed25519 AAAA... gha-deploy"]
#
# Idempotent: re-running updates packages to the pinned versions, units, configs, the Caddyfile
# and sudoers, and leaves secrets, data and releases alone. It never starts the app (there is no
# code until the first deploy) and never starts backups (see docs/DEPLOY.md: on a restore drill
# VM they must stay off, or the drill would write into the production backup).
#
# Third-party binaries are pinned by version and sha256 (the GitHub release digests). Every
# version was at least two weeks old when pinned, as for the Python and npm dependencies.
set -euo pipefail

CADDY_VERSION=2.11.7
CADDY_SHA256=a22b914ffd1958da42bc7ab13b7b62c6100634e0798ab594891d2d61d53ba749
LITESTREAM_VERSION=0.5.17
LITESTREAM_SHA256=a191a0928884d1820fab1f866ede1d0d5811c323d0587bf863a43481a82a7668
RCLONE_VERSION=1.75.2
RCLONE_SHA256=efbfe852181f7191eb3c9043ed1ab49c9b2d0ba045c61c926a5da111c939ec5c
UV_VERSION=0.12.10
UV_SHA256=173d95a0c32d18c896c46ba6fafbf3cf9c14ab74b033f81b76c883ef492a976b

SERVICE_USER=sound-sprouts
DEPLOY_USER=deploy
APP_ROOT=/opt/sound-sprouts
DATA_DIR=/var/lib/sound-sprouts
ETC_DIR=/etc/sound-sprouts
LIB_DIR=/usr/local/lib/sound-sprouts

hostname=""
deploy_key=""
while (($#)); do
  case "$1" in
    --hostname) hostname=${2:?}; shift 2 ;;
    --deploy-key) deploy_key=${2:?}; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[[ -n $hostname ]] || { echo "usage: $0 --hostname <host> [--deploy-key <public key>]" >&2; exit 2; }
[[ $hostname =~ ^[A-Za-z0-9.-]+$ ]] || { echo "bad hostname: $hostname" >&2; exit 2; }
[[ $EUID -eq 0 ]] || { echo "run as root" >&2; exit 1; }
[[ $(dpkg --print-architecture) == amd64 ]] || { echo "pinned packages are amd64 only" >&2; exit 1; }

here=$(cd "$(dirname "$0")" && pwd)
log() { printf '\n== %s\n' "$*"; }

log "base packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q python3 sqlite3 rsync curl ca-certificates ufw unattended-upgrades
# WeasyPrint (the SLP summary PDF, SPEC 14) needs Pango and HarfBuzz from the system, as its
# docs list them for a wheel install on Ubuntu, plus a font for the PDF text.
apt-get install -y -q libpango-1.0-0 libharfbuzz0b libpangoft2-1.0-0 libharfbuzz-subset0 \
  fonts-dejavu-core

# Downloads a pinned release asset, checks its sha256, prints the local path.
fetch() {
  local url=$1 sha=$2 out
  out="/var/cache/sound-sprouts/$(basename "$url")"
  mkdir -p /var/cache/sound-sprouts
  if ! echo "$sha  $out" | sha256sum -c --status 2>/dev/null; then
    curl -fsSL --retry 3 -o "$out.part" "$url"
    echo "$sha  $out.part" | sha256sum -c --quiet
    mv "$out.part" "$out"
  fi
  echo "$out"
}

install_deb() {  # name version url sha
  if [[ $(dpkg-query -W -f='${Version}' "$1" 2>/dev/null || true) != "$2" ]]; then
    apt-get install -y -q "$(fetch "$3" "$4")"
  fi
}

log "caddy $CADDY_VERSION, litestream $LITESTREAM_VERSION, rclone $RCLONE_VERSION"
install_deb caddy "$CADDY_VERSION" \
  "https://github.com/caddyserver/caddy/releases/download/v$CADDY_VERSION/caddy_${CADDY_VERSION}_linux_amd64.deb" \
  "$CADDY_SHA256"
install_deb litestream "$LITESTREAM_VERSION" \
  "https://github.com/benbjohnson/litestream/releases/download/v$LITESTREAM_VERSION/litestream-$LITESTREAM_VERSION-linux-x86_64.deb" \
  "$LITESTREAM_SHA256"
install_deb rclone "$RCLONE_VERSION" \
  "https://github.com/rclone/rclone/releases/download/v$RCLONE_VERSION/rclone-v$RCLONE_VERSION-linux-amd64.deb" \
  "$RCLONE_SHA256"
# Pinned packages are upgraded by editing this script, not by apt.
apt-mark hold caddy litestream rclone >/dev/null
# The package's own unit runs as root against /etc/litestream.yml; ours replaces it.
systemctl disable --now litestream.service 2>/dev/null || true
systemctl mask litestream.service >/dev/null

log "uv $UV_VERSION"
if [[ $(/usr/local/bin/uv --version 2>/dev/null || true) != "uv $UV_VERSION"* ]]; then
  tarball=$(fetch "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/uv-x86_64-unknown-linux-gnu.tar.gz" "$UV_SHA256")
  tmp=$(mktemp -d)
  tar -xzf "$tarball" -C "$tmp"
  install -m 0755 "$tmp/uv-x86_64-unknown-linux-gnu/uv" "$tmp/uv-x86_64-unknown-linux-gnu/uvx" /usr/local/bin/
  rm -rf "$tmp"
fi

log "users"
# Service user: owns the data, runs the app and the backups, cannot log in.
id "$SERVICE_USER" >/dev/null 2>&1 ||
  useradd --system --home-dir "$DATA_DIR" --no-create-home --shell /usr/sbin/nologin "$SERVICE_USER"
# Deploy user: GitHub Actions logs in as this user with the deploy key; owns the code only.
id "$DEPLOY_USER" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$DEPLOY_USER"
install -d -m 0700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh"
keys="/home/$DEPLOY_USER/.ssh/authorized_keys"
touch "$keys"
if [[ -n $deploy_key ]] && ! grep -qF "$deploy_key" "$keys"; then
  # restrict: no port, agent or X11 forwarding and no pty; rsync and the release command
  # need none of them.
  echo "restrict $deploy_key" >>"$keys"
fi
chown "$DEPLOY_USER:$DEPLOY_USER" "$keys"
chmod 0600 "$keys"

log "directories"
install -d -m 0755 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_ROOT" "$APP_ROOT/releases"
install -d -m 0750 -o "$SERVICE_USER" -g "$SERVICE_USER" "$DATA_DIR" "$DATA_DIR/media"
install -d -m 0750 -o root -g "$SERVICE_USER" "$ETC_DIR"
install -d -m 0755 "$LIB_DIR"

log "secrets (created empty from templates, never overwritten)"
for pair in "env.example:.env" "backup.env.example:backup.env"; do
  src=${pair%%:*} dst="$ETC_DIR/${pair##*:}"
  [[ -e $dst ]] || install -m 0600 -o "$SERVICE_USER" -g "$SERVICE_USER" "$here/$src" "$dst"
  chown "$SERVICE_USER:$SERVICE_USER" "$dst"
  chmod 0600 "$dst"
done

log "configs, scripts, units"
install -m 0644 "$here/litestream.yml" "$ETC_DIR/litestream.yml"
install -m 0755 "$here/media-backup.sh" "$LIB_DIR/media-backup.sh"
install -m 0755 "$here/restore.sh" /usr/local/sbin/sound-sprouts-restore
install -m 0755 "$here/backup-check.sh" /usr/local/sbin/sound-sprouts-backup-check
install -m 0755 "$here/run-as-service.sh" /usr/local/sbin/sound-sprouts-run
install -m 0644 "$here"/systemd/*.service "$here"/systemd/*.timer /etc/systemd/system/
# Journal retention (SPEC 19): entries older than 30 days go, with a size cap.
install -d -m 0755 /etc/systemd/journald.conf.d
install -m 0644 "$here/journald/sound-sprouts.conf" /etc/systemd/journald.conf.d/sound-sprouts.conf
systemctl restart systemd-journald

sudoers=$(mktemp)
sed "s/__DEPLOY_USER__/$DEPLOY_USER/" "$here/sudoers" >"$sudoers"
visudo -cqf "$sudoers"
install -m 0440 "$sudoers" /etc/sudoers.d/sound-sprouts-deploy
rm -f "$sudoers"

log "caddy"
install -d -m 0750 -o root -g caddy /etc/caddy/certs
sed "s/__HOSTNAME__/$hostname/g" "$here/caddy/Caddyfile" >/etc/caddy/Caddyfile
certs_ok=true
for f in origin.pem origin.key cloudflare-origin-pull-ca.pem; do
  if [[ ! -s /etc/caddy/certs/$f ]]; then
    echo "missing /etc/caddy/certs/$f (docs/DEPLOY.md, Cloudflare)"
    certs_ok=false
  fi
done

log "firewall: ssh and https only"
ufw allow OpenSSH >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

systemctl daemon-reload
systemctl enable sound-sprouts.service >/dev/null
if $certs_ok; then
  chown root:caddy /etc/caddy/certs/*
  chmod 0640 /etc/caddy/certs/*
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
  systemctl enable caddy >/dev/null
  systemctl reload-or-restart caddy
else
  echo "caddy not (re)started until the certificates are in place"
fi

log "done"
cat <<MSG
Next (docs/DEPLOY.md):
  - fill $ETC_DIR/.env and $ETC_DIR/backup.env (sudo -u $SERVICE_USER nano <file>)
  - first deploy from GitHub Actions (or deploy/push.sh $DEPLOY_USER@<host>)
  - production only, once the database exists:
      systemctl enable --now sound-sprouts-litestream.service sound-sprouts-media-backup.timer
  - once the database exists (production or a restored drill), recording retention (SPEC 17):
      systemctl enable --now sound-sprouts-retention.timer
MSG
