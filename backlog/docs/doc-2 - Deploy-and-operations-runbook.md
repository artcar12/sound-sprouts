---
id: doc-2
title: Deploy and operations runbook
type: guide
created_date: '2026-11-17 00:35'
updated_date: '2026-11-17 00:38'
---
How Sound Sprouts runs in production (SPEC section 19): first install, routine deploys,
secrets, backups and how to verify them, and the restore procedure with the record of the
restore tests. Everything here is versioned in `deploy/` and `.github/workflows/ci.yml`.

## Layout

```
Users -> Cloudflare (proxied DNS, SSL Full (strict), Authenticated Origin Pulls)
      -> Caddy :443 (Cloudflare Origin CA cert, requires Cloudflare's client cert)
      -> uvicorn 127.0.0.1:8000 (systemd: sound-sprouts.service)
SQLite  -> Litestream (sound-sprouts-litestream.service) -> Linode Object Storage  litestream/
media/  -> rclone nightly (sound-sprouts-media-backup.timer) -> Linode Object Storage  media/
```

The VM is Ubuntu 24.04 LTS on x86_64. 24.04 because its `python3` is 3.12, which the app
pins (`requires-python = ">=3.12,<3.13"`); the server never downloads an interpreter.

| On the server | What | Owner, mode | Comes from |
|---|---|---|---|
| `/opt/sound-sprouts/releases/<id>/` | one uploaded release, with its own `.venv` | deploy, 755 | `deploy/push.sh` (rsync) |
| `/opt/sound-sprouts/current` | symlink to the live release | deploy | `deploy/release.sh` |
| `/var/lib/sound-sprouts/sound-sprouts.db` | the SQLite database (WAL mode) | sound-sprouts, 750 dir | alembic, the app |
| `/var/lib/sound-sprouts/pre-migrate.db` | copy of the database taken just before the last migration that ran | sound-sprouts, 640 | the migrate unit (`app/migrate.py`) |
| `/var/lib/sound-sprouts/pre-migrate.db.failed` | marker left by a failed migration; blocks deploys until restored or cleared | sound-sprouts | the migrate unit |
| `/var/lib/sound-sprouts/media/` | uploads and recordings | sound-sprouts | the app |
| `/etc/sound-sprouts/.env` | app secrets and settings | sound-sprouts, 600 | `deploy/env.example`, then edited by hand |
| `/etc/sound-sprouts/backup.env` | Object Storage bucket and key | sound-sprouts, 600 | `deploy/backup.env.example`, then edited by hand |
| `/etc/sound-sprouts/litestream.yml` | Litestream config | root, 644 | `deploy/litestream.yml` |
| `/etc/caddy/Caddyfile` | Caddy config | root, 644 | `deploy/caddy/Caddyfile` (hostname filled in) |
| `/etc/caddy/certs/` | origin cert and key, Cloudflare's origin-pull CA | root:caddy, 640 | Cloudflare dashboard |
| `/etc/systemd/system/sound-sprouts*` | units | root | `deploy/systemd/` |
| `/etc/sudoers.d/sound-sprouts-deploy` | deploy may start the migration unit and restart the app, nothing else | root, 440 | `deploy/sudoers` |
| `/usr/local/lib/sound-sprouts/media-backup.sh` | the rclone job | root, 755 | `deploy/media-backup.sh` |
| `/usr/local/sbin/sound-sprouts-{run,restore,backup-check}` | admin helpers | root, 755 | `deploy/*.sh` |

Two users: `sound-sprouts` (system user, no login) owns the data and runs the app, Litestream
and rclone; `deploy` is the SSH login GitHub Actions uses, owns the code and can do nothing
else as root. Files that root or the backup units execute are root-owned copies, never files in
the deploy user's release tree. `install.sh` must be re-run (as root) to change any of them; a
deploy only changes the release tree.

### What serves what

The app owns every response's status and `Cache-Control`, so the behaviour is the same behind
Caddy, through Cloudflare, or on a bare uvicorn in development:

- `/api/*`, including a bare `/api` and unknown API paths: the app, JSON. Unknown paths are a
  JSON 404, never the SPA.
- `/api/media/{key}`: the app checks household membership; `Cache-Control: private`, so
  Cloudflare never caches it. Nothing under `media/` is served any other way.
- `/assets/*` (Vite's hashed bundle): `Cache-Control: public, max-age=31536000, immutable`.
  A missing asset is a 404, not `index.html`: after a deploy, an old tab asking for the previous
  bundle gets a clean error instead of HTML under a `.js` URL that Cloudflare would cache.
- Any other path with a file extension (`/favicon.ico`, `/robots.txt`): the file from `web/dist`
  if it exists (`no-cache`), else 404.
- Everything else (SPA routes such as `/parent/children/3`, which never contain a dot):
  `index.html` with `Cache-Control: no-cache`, so a deploy is picked up on the next load.
- A path containing a NUL byte: 404.

Caddy only terminates TLS (Cloudflare Origin CA certificate, client certificate required),
compresses, adds a few security headers (HSTS, nosniff, frame and referrer policy) and proxies
to `127.0.0.1:8000`. Cloudflare caches `.js` and `.css` by extension and honours the
immutable header; it does not cache HTML or extensionless paths by default, which is what we
want, so no Cache Rules are needed.

## Accounts and access (what the owner provides)

Done by the owner in their own accounts; nothing here is created by scripts.

1. **Linode VM:** Ubuntu 24.04 LTS, Shared CPU Nanode or 2 GB. Root login with an SSH key.
   Ideally in a different region from the bucket, so one outage cannot take both. Optional: a
   Linode Cloud Firewall allowing only 22 and 443 inbound (ufw on the VM does the same).
2. **Linode Object Storage:** one bucket and an access key limited to that bucket with
   read/write. A second key limited to the bucket with read-only is useful for restore drills.
   Optional: turn on bucket versioning for a second layer under Litestream's own retention.
3. **Cloudflare**, in the zone that holds the hostname. Everything is scoped to the app's
   hostname so other sites in the zone keep their own settings (the zone may be on Flexible):
   - DNS: an `A` record for the hostname, pointing at the VM, **Proxied**.
   - Rules > Configuration Rules: `(http.host eq "<hostname>")`, SSL **Strict** (Full
     (strict) for this hostname only). If the whole zone can be Full (strict), set it on
     SSL/TLS > Overview instead.
   - Rules > Redirect Rules: `http://<hostname>/*` to `https://<hostname>/${1}`, 301, preserve
     query string (port 80 is closed on the VM; zone-wide Always Use HTTPS also works if the
     zone allows it).
   - SSL/TLS > Origin Server > Create Certificate with **Use my private key and CSR**: make the
     key and CSR on the VM so the key never leaves it, hostname `<hostname>` only, 15 years.
     Do this on the VM **after the first `install.sh` run** (First install below), which
     installs Caddy, creates the `caddy` group and `/etc/caddy/certs` (root:caddy, 750):
     ```bash
     cd /etc/caddy/certs
     (umask 077; openssl ecparam -genkey -name prime256v1 -noout -out origin.key)
     openssl req -new -key origin.key -subj "/CN=<hostname>" \
       -addext "subjectAltName=DNS:<hostname>" -out /root/origin.csr
     ```
     Paste `/root/origin.csr`, save the certificate it returns as `/etc/caddy/certs/origin.pem`.
   - SSL/TLS > Origin Server > Authenticated Origin Pulls: **Global** on. Origins that do not
     ask for a client certificate ignore it. Global AOP uses Cloudflare's shared client
     certificate, so Caddy accepts any Cloudflare zone's pulls, not only this one's; SNI must
     still match the one site, and per-hostname AOP with our own certificate is the stricter
     form if that ever matters. On the VM (also after the first `install.sh` run):
     `curl -fsS https://developers.cloudflare.com/ssl/static/authenticated_origin_pull_ca.pem -o /etc/caddy/certs/cloudflare-origin-pull-ca.pem`.
     Caddy then refuses any connection that is not from Cloudflare, so the VM's IP cannot be
     used to skip Cloudflare. Turn it on **before** Caddy starts with the shipped Caddyfile, or
     every request fails the handshake.
4. **GitHub:** a private repository with this code as its remote, then (Settings):
   - Environments > New environment `production`; deployment branches: `main` only.
     Environment secret **`DEPLOY_SSH_KEY`**: the private half of the deploy key. This is the
     only secret Actions holds.
   - Secrets and variables > Actions > Variables (repository level, not secret):
     `DEPLOY_HOST` (the VM's IP address: SSH does not go through the Cloudflare proxy),
     `DEPLOY_KNOWN_HOSTS` (the VM's host key line, see below), optionally `DEPLOY_USER`
     (defaults to `deploy`). The deploy job is skipped while `DEPLOY_HOST` is unset, so CI stays
     green before the server exists.

## First install

From a laptop with this repo, as the owner:

```bash
# 1. Deploy key: generated locally, public half to the server, private half to GitHub only.
ssh-keygen -t ed25519 -N "" -C "sound-sprouts gha deploy" -f /tmp/sprouts_deploy
# 2. Copy the deploy folder and the deploy key's public half to the VM.
rsync -a deploy/ root@<vm-ip>:/root/sound-sprouts-deploy/
scp /tmp/sprouts_deploy.pub root@<vm-ip>:/root/
ssh root@<vm-ip>
```

On the VM, as root, in this order:

```bash
# 1. Install. Without certificates yet it says so and leaves Caddy stopped.
/root/sound-sprouts-deploy/install.sh --hostname <hostname> --deploy-key "$(cat /root/sprouts_deploy.pub)"
# 2. The three files in /etc/caddy/certs/: origin key and CSR, the certificate Cloudflare
#    returns, the origin-pull CA ("Accounts and access", Cloudflare). Needs step 1's caddy group.
# 3. Re-run install.sh: it checks the certificates, validates the Caddyfile and starts Caddy.
/root/sound-sprouts-deploy/install.sh --hostname <hostname>
sudo -u sound-sprouts nano /etc/sound-sprouts/.env         # LLM_MODEL, LLM_API_KEY
sudo -u sound-sprouts nano /etc/sound-sprouts/backup.env   # bucket, endpoint, region, key
```

LLM setup for the OpenCode Go plan: `LLM_MODEL=openai/deepseek-v4-pro`,
`LLM_API_BASE=https://opencode.ai/inference/go/openai/v1` and the Go key in `LLM_API_KEY`.
LiteLLM has no `opencode_go/` provider (that prefix fails with "LLM Provider NOT provided"), so Go
is reached through its OpenAI-compatible endpoint. Go also refuses calls without an
`x-opencode-session` header; the app sends one on every call (a new id per task run) along with
`User-Agent: sound-sprouts/<version>`. Restart the app after editing `.env`.

`install.sh` installs the pinned Caddy, Litestream, rclone and uv (sha256-checked), creates the
users, directories, units, sudoers rule and firewall (22 and 443 only), and writes the env files
from the templates if they do not exist. It starts Caddy only when the three certificate files
are present at the time it runs, so it has to be run again once they are. It does not start the
app (no code yet) or the backups.

Back on the laptop:

```bash
ssh-keyscan -t ed25519 <vm-ip>      # compare with the fingerprint on the VM: ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

Put that line in the `DEPLOY_KNOWN_HOSTS` variable, the contents of `/tmp/sprouts_deploy` in
the `DEPLOY_SSH_KEY` secret, the IP in `DEPLOY_HOST`, then delete `/tmp/sprouts_deploy*`. Push
`main`: CI runs, then the deploy job uploads the release, runs `alembic upgrade head` (this
creates the database on the first deploy) and starts the app.

Then on the VM:

```bash
# The household and login (SPEC 18); the password is prompted for.
sudo sound-sprouts-run .venv/bin/python scripts/seed.py --household "<name>" --email <email>
# Backups, production only, once the database exists.
systemctl enable --now sound-sprouts-litestream.service sound-sprouts-media-backup.timer
systemctl start sound-sprouts-media-backup.service   # first media sync now rather than tonight
# Recording retention (SPEC 17), once the database exists (production or a restored VM).
systemctl enable --now sound-sprouts-retention.timer
```

Check: `https://<hostname>` shows the login page; `curl -sk https://<vm-ip>/` fails the TLS
handshake (no Cloudflare client certificate); `sudo sound-sprouts-backup-check` passes.

Server hardening worth doing once by hand (not scripted, to avoid locking anyone out): in
`/etc/ssh/sshd_config.d/`, `PasswordAuthentication no` and `PermitRootLogin prohibit-password`.
Ubuntu's unattended-upgrades applies security updates; the pinned Caddy, Litestream and rclone
are held and upgraded by editing `install.sh` (below).

## Routine deploy

Push to `main`. The `ci` job lints, tests, checks the OpenAPI types and builds `web/dist`; the
`deploy` job (`needs: ci`) then runs `deploy/push.sh`:

1. rsync the runtime files (`deploy/rsync-filter`: `app/`, `content/`, `migrations/`,
   `scripts/`, `deploy/`, `web/dist/`, `alembic.ini`, `pyproject.toml`, `uv.lock`) into a new
   `/opt/sound-sprouts/releases/<UTC time>-<commit>/`;
2. over SSH, `deploy/release.sh` in that release: `uv sync --locked --no-dev` into the
   release's `.venv`, switch `current` to it, `sudo systemctl start sound-sprouts-migrate`
   (as the service user, `app/migrate.py`: when this release has a migration to apply, copy the
   database to `pre-migrate.db` with `VACUUM INTO`, then `alembic upgrade head`),
   `sudo systemctl restart sound-sprouts`, and wait up to 30 s for `/api/health`, which opens
   the database and checks that every table the models expect exists.

If the migration, the restart or the health check fails, `current` goes back to the previous
release and the app is restarted on it; the job fails. A migration that already ran is not
undone, so a migration must keep working with the previous release's code (add columns as
nullable or with a default; drop things one release later). The last five releases are kept.

The API has the same rule for the installed app (SPEC 19.1, TASK-37). The service worker
answers page loads from the shell it cached, and a new version takes over only after Reload in
parent mode or once every tab of the app is closed, so a kid-mode tab (and its queued tries)
keeps running the previous release's frontend across a deploy. Before pushing a change to the
attempt batch (`POST /api/sessions/{id}/attempts`), session start or session end, check that
the previous release's payloads are still accepted for at least one deploy cycle: add fields as
optional, keep old ones, and remove them one release later. The same holds for what that old tab
reads back: keep the fields the previous release reads from their answers (the session start
answer with its rounds, the attempt batch answer, `/api/media/...`), adding new ones beside them
and renaming or removing old ones one release later. A payload the server now answers 422 comes
back to that device as refused tries the parent has to discard; a missing answer field breaks
the old tab's practice the same way.

### A migration failed

SQLite DDL is not transactional through the driver the app uses, so a migration that fails part
way (for example a batch table rebuild between dropping the old table and renaming the new one)
leaves the database half migrated, with `alembic_version` still at the old revision. The deploy
has already rolled back to the previous release, and its health check fails if a table is
missing. The failed run also writes `/var/lib/sound-sprouts/pre-migrate.db.failed` (time,
revision, error). While that marker exists the migrate unit refuses to snapshot or migrate and
fails, so every later deploy fails and rolls back too: a push of a fixed migration cannot
overwrite the good snapshot with a copy of the half-migrated database. Nothing deploys until
you deal with it, in one of two ways.

A migration also fails when `PRAGMA foreign_key_check` finds a broken reference after it ran
(`migrations/env.py` runs it, since migrations run with foreign keys off so a table rebuild
cannot cascade deletes; SPEC 19). The error names the tables, for example
`session -> child`. Then every statement has run and `alembic_version` may already be at the
new revision, so this is always the first case below: restore the snapshot.

The migration changed something (a table missing, `/api/health` 503, or unsure): put the
database back as it was just before the migration, from the snapshot the migrate unit took:

```bash
ssh root@<vm-ip>
journalctl -u sound-sprouts-migrate -n 50          # what failed; "snapshot: ..." names the copy
systemctl stop sound-sprouts.service
sudo sound-sprouts-run .venv/bin/python -m app.migrate restore-snapshot
systemctl start sound-sprouts.service
curl -fsS http://127.0.0.1:8000/api/health
```

`restore-snapshot` checks the copy's integrity, writes it into the live database through
SQLite's backup API, so the file stays in WAL mode and Litestream replicates the restore like
any other write (it can keep running), and removes the failure marker. Anything written between
the snapshot and the restore is lost: the app keeps running on the previous release after the
rollback, so restore soon, and expect to lose what was written since the failed deploy.

The failed run changed nothing (the journal shows it failed before its first statement, for
example a locked database or a bad environment, and the schema is intact): keep the database
and only remove the marker:

```bash
sudo sound-sprouts-run .venv/bin/python -m app.migrate clear-failed
```

Then deploy again (re-run the GitHub Actions job, push, or `deploy/push.sh`). The snapshot is
taken only when a migration is pending and is replaced by the next successful snapshot. Older
states: Litestream point-in-time restore (Restore, below).

Manual deploy or redeploy, from a laptop whose key is in the deploy user's `authorized_keys`:

```bash
make build
deploy/push.sh deploy@<vm-ip>
```

Manual rollback to an older release still on the server (does not undo migrations):

```bash
ssh deploy@<vm-ip> 'ls -1t /opt/sound-sprouts/releases'
ssh deploy@<vm-ip> /opt/sound-sprouts/releases/<id>/deploy/release.sh <id>
```

If a migration landed after that release, the database is at a revision the older release does
not know. The migrate unit sees that and skips the migration ("database is at ..., which this
release does not know ...; skipping the migration" in `journalctl -u sound-sprouts-migrate`),
takes no snapshot, and the older code starts on the newer schema, which the one-deploy
compatibility rule above allows. Rolling back further than one release with a migration in
between is not covered by that rule; check the migrations first. The next normal deploy
migrates as usual.

Logs: `journalctl -u sound-sprouts -f`, `-u sound-sprouts-migrate`, `-u caddy`,
`-u sound-sprouts-litestream`, `-u sound-sprouts-media-backup`. LLM prompts and replies are
logged redacted to the app's journal (SPEC 16).

Journal retention (SPEC 19): `install.sh` installs `deploy/journald/sound-sprouts.conf` as
`/etc/systemd/journald.conf.d/sound-sprouts.conf` and restarts journald. Entries older than 30
days are deleted (`MaxRetentionSec=30day`), and the journal never grows past 500 MB
(`SystemMaxUse=500M`), whichever comes first. Check with `journalctl --disk-usage` and
`journalctl --list-boots | head -1`.

Rater tokens (SPEC 18): the app's access log writes `/rate/[token]`, and the shipped Caddyfile
filters `request>uri` the same way in its access log and its runtime log (`format filter`,
`wrap console`, a `regexp` on `/rate/<token>`). That filter must be live on the VM before any
listening link is shared: a Caddyfile from before TASK-16's fix round writes every rater visit's
token into `journalctl -u caddy`. A deploy does not update `/etc/caddy/Caddyfile`; re-run
`install.sh --hostname <hostname>` as root (it validates the Caddyfile and reloads Caddy), then
check with `journalctl -u caddy | grep -c '/rate/[A-Za-z0-9_-]\{20,\}'` (0 after a test visit).
Cloudflare's own request logs are outside this repo.

## Secrets

| Secret | Where it lives | Who can read it |
|---|---|---|
| `LLM_API_KEY` and app settings | `/etc/sound-sprouts/.env` | the service user (and root) |
| Object Storage access key | `/etc/sound-sprouts/backup.env` | the service user (and root); loaded only by the Litestream, media-backup, restore and check units, not by the app |
| Cloudflare origin key | `/etc/caddy/certs/origin.key` | root and the caddy group |
| Deploy SSH key (private) | GitHub environment `production`, secret `DEPLOY_SSH_KEY` | the deploy job |

Nothing secret is in the repo: `deploy/env.example` and `deploy/backup.env.example` are
templates with empty values, the Litestream config expands `${BACKUP_*}` from the environment,
and rclone's remote is built from environment variables inside `media-backup.sh`, so keys never
appear on a command line or in `ps`. Keep a copy of both env files in the owner's password
manager: a restore onto a fresh VM needs them.

The app and the backup jobs run as the same user, so code running in the app could read
`backup.env`. Keeping the files apart stops accidental exposure (an environment dump, a library
logging its environment), not a compromised app. Use a bucket-limited key so a leak exposes
only the backups.

Rotation: edit the file (`sudo -u sound-sprouts nano ...`), then `systemctl restart` the units
that use it. For the deploy key, add the new public key with
`install.sh --deploy-key`, update the GitHub secret, then remove the old line from
`/home/deploy/.ssh/authorized_keys`.

## Backups

- **Database:** Litestream streams every committed transaction to
  `s3://<bucket>/litestream/sound-sprouts.db` within about a second, and takes a full snapshot
  daily, kept 14 days (`deploy/litestream.yml`). Point-in-time restore reaches back to the
  oldest snapshot. The app runs SQLite in WAL mode with a 5 s busy timeout, which Litestream
  needs (`app/db.py`).
- **Media:** `rclone sync` of `/var/lib/sound-sprouts/media` to `s3://<bucket>/media/` nightly
  at about 03:30 server time, and at the next boot if the VM was off. Files deleted on the
  server are moved to `media-deleted/<date>/` in the bucket rather than dropped. Recordings
  made since the last run are not yet backed up.
- **Deleted data in backups:** deleting a child or a household (SPEC 18), or recordings by
  the retention job (SPEC 17), removes them from the server at once. The database replica
  keeps them until the snapshots that hold them age out (14 days). Deleted media files are
  moved to `media-deleted/<date>/` by the next nightly sync. After each sync the same run
  deletes the `media-deleted/<date>/` folders older than `MEDIA_DELETED_DAYS` days
  (`/etc/sound-sprouts/backup.env`, default 90; the folder's date is the day the file left the
  server). So a deleted recording is gone from every backup within that many days plus one.
  It logs counts only (`journalctl -u sound-sprouts-media-backup`). To see what a prune would
  delete without deleting: `sudo -u sound-sprouts bash -c 'set -a; . /etc/sound-sprouts/backup.env;
  /usr/local/lib/sound-sprouts/media-backup.sh prune --dry-run'`. The privacy policy draft
  should name the period chosen.
- **Recording retention:** `sound-sprouts-retention.timer` runs `python -m app.retention`
  daily at 03:00 as the service user (before the 03:30 media sync), and the app runs it once
  at startup. It logs counts only (`journalctl -u sound-sprouts-retention`). It does nothing
  until a household picks a window other than "keep" in Settings.
- **Not backed up, by design:** the code (in git), the env files and certificates (in the
  owner's password manager and Cloudflare).

### Backup verification

Monthly, and after any change to backups or the server:

```bash
sudo sound-sprouts-backup-check
```

It checks that Litestream and the media timer are running and the last media sync succeeded,
restores the latest database replica to a scratch file with a full `integrity_check` and prints
per-table row counts next to the live ones, and runs `rclone check` of the media folder against
the bucket. It exits non-zero on any failure. Recordings uploaded since the last nightly sync
show as differences; run `systemctl start sound-sprouts-media-backup` first for a clean result.

## Restore

`sound-sprouts-restore` (from `deploy/restore.sh`) stops the app and backups, refuses to
overwrite an existing database or media folder without `--force` (which also removes
Litestream's local state, `.sound-sprouts.db-litestream` beside the database, and any
`pre-migrate.db` and failure marker of the replaced database; the `.sound-sprouts.db-litestream`
name is from the Litestream 0.5 docs and still to be confirmed on the VM with
`ls -a /var/lib/sound-sprouts`), runs `litestream restore`
(latest, or `--timestamp`) with a full integrity check, copies the media back with rclone,
prints row counts, and migrates and starts the app if a release is present.

**Never run Litestream or the media backup on a second server pointed at the production
bucket.** It would write a second history into the same replica. On a drill VM the backups stay
off (the default); `--enable-backups` is only for a real recovery that replaces production.

### Restore drill (fresh VM)

Before daily use starts and again before inviting anyone else (SPEC 19):

1. On production, write down the row counts and media file count:
   `sudo sound-sprouts-backup-check` (the "live" column) and
   `find /var/lib/sound-sprouts/media -type f | wc -l`. Use the fake test household only.
2. Create a new Linode (Ubuntu 24.04). Copy `deploy/` to it and run
   `install.sh --hostname restore-test.<zone>` (do not pass a deploy key unless you want
   Actions able to reach it). Then, as in "Accounts and access", make its own origin key, CSR
   and certificate for `restore-test.<zone>` (the production certificate covers only the
   production hostname) and fetch the origin-pull CA, add `restore-test.<zone>` to the Full
   (strict) configuration rule, and run `install.sh --hostname restore-test.<zone>` again to
   start Caddy.
3. Fill `/etc/sound-sprouts/.env` (as production; `LLM_API_KEY` can stay empty) and
   `/etc/sound-sprouts/backup.env` (same bucket, ideally the read-only key for a drill; a real
   recovery needs the read/write key, see below).
4. `sudo sound-sprouts-restore`. It prints the restored row counts and media file count;
   compare them with step 1.
5. Put a release on it from the laptop. Let your own key in as the deploy user
   (`install.sh --hostname restore-test.<zone> --deploy-key "$(head -1 /root/.ssh/authorized_keys)"`
   on the drill VM), then `make build` and `deploy/push.sh deploy@<drill-ip>`. This migrates
   and starts the app on the restored data.
6. Cloudflare DNS: a proxied `A` record `restore-test` to the drill VM. Open
   `https://restore-test.<zone>`, sign in with the production login, and check the children,
   goals, a session's attempts, and a parent recording or uploaded picture (media).
7. Record the result in the log below (date, VM, counts, what was checked, time taken).
8. Tear down: delete the DNS record, the drill VM and its origin certificate (SSL/TLS > Origin
   Server, Revoke), take its hostname out of the configuration rule, and revoke the read-only
   key if it was made for the drill.

### Real recovery

Production VM lost or broken: steps 2 to 5 above with the production hostname, the
**read/write** key in `backup.env` in step 3 (Litestream and rclone write to the bucket once
backups are on; the read-only key would make them fail), and
`sudo sound-sprouts-restore --enable-backups` in step 4; install the GitHub deploy key
(`install.sh --deploy-key`);
update `DEPLOY_HOST` and `DEPLOY_KNOWN_HOSTS` in GitHub; point the Cloudflare `A` record at the
new VM; destroy the old VM so it can never resume replicating.

### Restore test log

| Date | Backup age | DB rows restored vs prod | Media files | Checked in the app | Result |
|---|---|---|---|---|---|
| 2026-11-11 | Seconds (Litestream continuous; restore at 16:15 UTC) | Every table equal to `sound-sprouts-backup-check` live counts (attempt 20, target_word 47, session 2, user 1); integrity check passed | 0 in prod, 0 restored | Fresh Nanode (Ubuntu 24.04, Atlanta), install.sh, prod .env and backup.env copied server to server (read/write key, backups left off), `sound-sprouts-restore` (4.5 s), release from main via push.sh (migrations ran, healthy). Checked over an SSH tunnel to 127.0.0.1:8000 instead of a Cloudflare hostname (steps 2 and 6 certificate and DNS skipped): signed in with the production login, child, approved goal, session 2 with 20 attempts (17 correct, 3 close), open level-up suggestion and mix-up entries all present. Media not exercised (none exist yet). About 15 min from VM boot to verified | Pass |

## Developer setup

- **Python:** `uv sync` (or `make install`) into `.venv`.
- **Frontend:** Node 24 from `nvm` per command (the machine default is 18 on purpose), `npm --prefix web ci`.
- **PDF (WeasyPrint):** the SLP summary PDF (SPEC 14) needs Pango and HarfBuzz from the system.
  On a Mac: `brew install pango` (Homebrew formula only; it brings HarfBuzz, cairo and glib).
  If WeasyPrint still says it cannot load `libpango-1.0-0`, point the loader at Homebrew's
  libraries for that command: `DYLD_FALLBACK_LIBRARY_PATH=$(brew --prefix)/lib`. On the VM
  `deploy/install.sh` installs `libpango-1.0-0 libharfbuzz0b libpangoft2-1.0-0
  libharfbuzz-subset0 fonts-dejavu-core`; re-run it once after the deploy that adds the PDF,
  or the PDF route answers 503 `pdf_unavailable` and logs why (the rest of the app is
  unaffected, WeasyPrint is imported only when a PDF is made).

## Dependency updates

The supply-chain rule (SPEC 16): nothing newer than two weeks at the time it is pinned.

- **Python:** `[tool.uv] exclude-newer` in `pyproject.toml` holds the cutoff. To upgrade, move it
  to a date at least two weeks back, `uv lock --upgrade-package <name>` (or `uv lock --upgrade`),
  run `make test`, commit `pyproject.toml` and `uv.lock` together.
- **Frontend (npm):** npm has no setting equivalent to `exclude-newer`, so the date goes on the
  command each time. Use a date at least two weeks back and the Node 24 from `nvm` (the
  machine default is 18):

  ```bash
  PATH="$HOME/.nvm/versions/node/v24.15.0/bin:$PATH" npm --prefix web install --before=<YYYY-MM-DD> <package>@<version>
  ```

  `npm install --before=<date>` (no package) refreshes the lockfile within the cutoff. CI and
  the deploy use `npm ci`, which installs exactly what `web/package-lock.json` holds;
  `web/.npmrc` keeps exact versions (`save-exact`). Record the cutoff date used in the commit
  message.
- **Server binaries** (`deploy/install.sh`): Caddy, Litestream, rclone and uv are pinned by
  version and sha256 (the GitHub release asset digest:
  `gh api repos/<owner>/<repo>/releases/tags/<tag> --jq '.assets[] | .name + " " + .digest'`).
  Pick a release at least two weeks old, update both lines, re-run `install.sh` on the server.
- **GitHub Actions:** pinned by full commit SHA with the version in a comment. To upgrade, pick a
  tag at least two weeks old, `gh api repos/<owner>/<repo>/commits/<tag> --jq .sha`, and update
  both.
