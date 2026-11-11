---
id: TASK-8
title: Deploy and restore test
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:29'
updated_date: '2026-11-11 16:26'
labels: []
milestone: m-0
dependencies:
  - TASK-7
references:
  - docs/SPEC.md
ordinal: 8000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Puts Stage 1 on the Linode VM and proves backups restore before daily use starts. Implements SPEC.md section 19 (Caddy, uvicorn under systemd, Cloudflare proxied DNS with Full strict TLS, Litestream to Linode Object Storage, nightly rclone of media, secrets in .env, deploy job in GitHub Actions: rsync over SSH, alembic upgrade head, systemctl restart).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 GitHub Actions deploys to the Linode VM after CI passes: rsync over SSH, alembic upgrade head, systemctl restart sound-sprouts; Actions holds only the deploy SSH key
- [x] #2 uvicorn runs under systemd behind Caddy; Cloudflare proxies DNS with Full (strict) TLS; .env on the server is readable only by the service user
- [x] #3 Litestream replicates SQLite continuously to Linode Object Storage and rclone syncs media nightly
- [x] #4 A restore from Object Storage to a fresh VM is performed and documented, and the restored app serves the restored data
- [x] #5 A parent can set up the child, approve targets, and run a say-it or minimal pairs session on a phone or iPad with every attempt logged, on the deployed site (Stage 1 done when)
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Serving fixes in app/main.py with tests first: NUL byte 404, bare /api JSON 404, missing assets and file-like paths 404, hashed assets immutable cache and index no-cache (app owns cache headers, Caddy only proxies).
2. SQLite WAL + busy_timeout in make_engine (Litestream needs WAL), with a test.
3. deploy/: install.sh (root bootstrap, pinned Litestream/rclone/uv with sha256), systemd units (app, migrate oneshot, litestream, media backup service+timer), Caddyfile (Cloudflare Origin CA cert, Authenticated Origin Pulls), litestream.yml (env-expanded bucket/endpoint), media-backup.sh, release.sh (per-release dirs, uv sync, migrate, restart, health check, rollback, prune), push.sh (rsync + ssh), restore.sh, backup-check.sh, env templates, sudoers.
4. Deploy job in .github/workflows/ci.yml after the ci job, every action pinned by SHA; only secret is DEPLOY_SSH_KEY.
5. Local tests: release.sh with stubbed sudo/systemctl/curl/uv (switch, rollback, prune), workflow pin check, rsync filter, bash -n on scripts.
6. docs/DEPLOY.md runbook: first install, routine deploy, secrets, backup verification, restore; frontend dep refresh rule (npm install --before). SPEC 19 + changelog 1.15.
7. Commit local work, then stop for live access (VM, Cloudflare, Object Storage, GitHub remote and secrets). Live: first install, deploy, restore drill on a fresh VM, record date in DEPLOY.md, AC5 walkthrough on a phone.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions (local build, 2026-11-06):
- App owns 404s and Cache-Control for the SPA, Caddy only terminates TLS and proxies: same behaviour behind Caddy, Cloudflare or bare uvicorn. Hashed /assets/* immutable 1y; index.html and other dist files no-cache; missing /assets/* or any path whose last segment has an extension is 404 (SPA routes are numeric ids, never contain a dot); NUL byte 404; bare /api JSON 404 (/api/ already was).
- SQLite WAL + busy_timeout 5000 + synchronous NORMAL in make_engine: Litestream needs WAL; checkpoints take a brief lock.
- TLS: Cloudflare Origin CA cert in Caddy (auto_https off) plus Authenticated Origin Pulls (client_auth require_and_verify), rather than Let's Encrypt through the proxy. No ACME, no port 80, origin answers only Cloudflare.
- Users: deploy (SSH, owns /opt/sound-sprouts code) and sound-sprouts (system, owns /var/lib/sound-sprouts data, runs app + backups). Sudoers: deploy may only start sound-sprouts-migrate.service and restart sound-sprouts.service. Migration is a oneshot unit so it runs as the service user with the same EnvironmentFile parsing as the app.
- Release directories (releases/<UTC time>-<sha12>, current symlink, per-release .venv via uv sync --locked --no-dev on system python3.12) with health check and rollback; keeps 5. Re-runs never write into the live release.
- Ubuntu 24.04 LTS, not 26.04: the app pins Python 3.12 and 24.04's python3 is 3.12; no interpreter downloads on the server.
- Secrets: /etc/sound-sprouts/.env (app) and /etc/sound-sprouts/backup.env (Object Storage key, loaded only by Litestream/rclone/restore/check units), both sound-sprouts 0600. Litestream config expands ${BACKUP_*}; rclone remote built from env inside media-backup.sh, so keys never hit argv.
- Pinned binaries (>= 2 weeks old, sha256 from GitHub release digests): Caddy 2.11.7, Litestream 0.5.17, rclone 1.75.2, uv 0.12.10; apt-mark hold. Caddy 2.11.8 (security hardening) is newer than two weeks; candidate after 2026-11-18.
- Actions pinned by SHA in ci.yml (checkout v4.4.0, setup-uv v6.8.0, setup-node v4.4.0, upload-artifact v4.6.2, download-artifact v4.3.0), same major versions as before. Deploy job in ci.yml (needs: ci), environment production, secret DEPLOY_SSH_KEY only; DEPLOY_HOST / DEPLOY_KNOWN_HOSTS / DEPLOY_USER are repo variables; job skipped while DEPLOY_HOST unset so CI stays green before the server exists.
- Restore drill must never run Litestream or the media timer against the production bucket; install.sh never starts backups, restore.sh enables them only with --enable-backups.
- rclone sync uses --backup-dir media-deleted/<date> so local deletes stay recoverable. Litestream snapshots daily, 14-day retention.
- Local tests: tests/deploy (release.sh with stubbed sudo/systemctl/uv/curl via BASH_ENV: switch, order, rollback, prune; config checks: SHA pins, only secret, units, litestream paths, sha256 pins, rsync filter contents). install.sh/restore.sh/backup-check.sh only syntax-checked locally (need a Linux root host); first real run is the live install.

Local work committed. ACs left unchecked: all five need the live VM, Cloudflare, Object Storage and a GitHub remote (AC1 needs a real deploy run, AC2 the running server, AC3 replication running, AC4 the drill, AC5 a phone session on the deployed site). Blocked on owner access; see docs/DEPLOY.md 'Accounts and access'.

Live setup 2026-11-06:
- VM: new Linode Nanode 1 GB 'sound-sprouts', Ubuntu 24.04.4, Atlanta (us-southeast). Admin access with a dedicated key; no Linode Cloud Firewall (ufw allows 22 and 443 only). The shared Linode was not touched.
- Object Storage: bucket sound-sprouts-backup in Washington 2 (endpoint us-iad-18.linodeobjects.com). Atlanta has no Object Storage, and a separate region is better for backups anyway; owner approved. Read/write key limited to that bucket, created by the owner, who keeps the secret.
- Cloudflare zone homelifeintelligence.com runs other sites in Flexible mode, so everything is scoped to sprouts.homelifeintelligence.com: proxied A record, a Configuration Rule for SSL Strict on that host, a Redirect Rule http to https (301, query kept), and an Origin CA certificate for that host only, issued from a CSR made on the VM so the private key never left it. Global Authenticated Origin Pulls is on. DEPLOY.md updated to match (no wildcard cert; the drill VM makes its own).
- install.sh ran cleanly on the VM (pinned binaries, users, ufw, units); Caddy started once the certificates were in place. Checks: the main site still returns 200; a direct connection to the VM IP fails the TLS handshake.
- First release deployed by hand with deploy/push.sh (the runbook's alternative to Actions): migrations ran, health ok, WAL on. Live checks: / no-cache, hashed asset immutable, /api returns 404.
- GitHub: environment production created, limited to main. Setting DEPLOY_SSH_KEY and the DEPLOY_HOST / DEPLOY_KNOWN_HOSTS variables was blocked by the session's permission check; owner action needed.
- AC4 (restore drill) is deferred by the owner. restore.sh and the runbook section are unchanged apart from the certificate step; TASK-8 stays In Progress until the drill is done.

- Follow-up: every 404 the app returns (unknown /api paths, missing files, NUL paths, frontend not built) now sends Cache-Control: no-store. Live, Cloudflare had been adding a 4 hour browser TTL to a missing /assets file. Tests in tests/test_app.py.

Live verification 2026-11-06: push of 572eae5 ran CI then deploy (run 42270202725, both green), current -> releases/20261106T182525Z-572eae51aecc; live 404 returns Cache-Control no-store. sound-sprouts and caddy active; Cloudflare Full (strict) via config rule for the host, origin CA cert plus AOP; /etc/sound-sprouts/.env and backup.env 600 sound-sprouts, dir 750 root:sound-sprouts. Litestream and media backup timer enabled (next run 03:33 UTC); sound-sprouts-backup-check all ok (replica restores and passes integrity_check, row counts match, media 0 differences). Owner household seeded by the user. AC4 restore drill deferred; AC5 phone session pending with the user.

AC5 verified 2026-11-06: the user ran the walkthrough on a phone on the live site. Live DB has household, user, child, one approved goal with target 1 (47 target words), session 1 (say_it, word level, started 18:52 UTC) and two parent-scored attempts (bear correct, bat close) with matching timestamps. Session 1 has no ended_at: the user left kid mode with browser back because the Grown-ups hold does not work on a phone (TASK-33). UX gaps found in the walkthrough: TASK-30 to TASK-35. AC4 restore drill still deferred, so TASK-8 stays In Progress.

Correction 2026-11-06: AC5 unchecked. The user stopped the walkthrough after two attempts on purpose: too much UX needs to change (TASK-30 to TASK-35), so a full run now would have to be redone anyway. AC5 is deferred until those land, then a full phone re-test on the live site.

Review fixes 2026-11-06 (reviewer FAIL, seven findings; coordinator decisions for 1 and 2):
1. Half-applied migration: sound-sprouts-migrate.service now runs app/migrate.py. ExecStartPre 'python -m app.migrate snapshot' copies the DB with VACUUM INTO to /var/lib/sound-sprouts/pre-migrate.db (written to .part then renamed, overwriting the previous one), only when this release has a migration pending, so the copy is always the state just before the last migration that ran (a no-op deploy or a rollback does not overwrite it). ExecStart 'python -m app.migrate upgrade' runs alembic upgrade head. Restore: 'sudo sound-sprouts-run .venv/bin/python -m app.migrate restore-snapshot' with the app stopped; integrity_check on the copy, then SQLite backup API into the live file, so it stays WAL and Litestream sees ordinary writes. Migration connection left non-transactional (coordinator decision). DEPLOY.md 'A migration failed'.
2. Manual rollback after a schema change: 'upgrade' skips (exit 0, logged) when alembic_version holds a revision this release's migrations do not contain. Revisions are linear and every release ships all older ones, so unknown means ahead. No snapshot in that case. No flag. DEPLOY.md rollback section says so, and that rolling back past more than one migration is outside the one-deploy compatibility rule.
3. release.sh: a failing systemctl restart now rolls back like the migration and health check.
4. /api/health inspects the DB and returns 503 when it cannot be opened or any model table is missing (catches a dropped table from a failed batch rebuild). Columns are not compared. OpenAPI unchanged. tests/test_app.py clients now use a tmp DB with tables instead of the default repo DB path.
5. Caddyfile: reverse_proxy sets header_up X-Forwarded-For {client_ip}, so uvicorn (trusting only 127.0.0.1) sees the CF-Connecting-IP client; comments corrected, and a note that Global AOP accepts any Cloudflare zone (per-hostname AOP is the strict form). Not validated locally (no caddy here); install.sh runs caddy validate before reloading.
6. restore.sh --force removes .sound-sprouts.db-litestream (Litestream 0.5 local state, per its docs) and any pre-migrate.db of the replaced DB. Path to be confirmed on the VM with ls -a /var/lib/sound-sprouts.
7. DEPLOY.md: certificate steps come after the first install.sh run (it installs Caddy, the caddy group and /etc/caddy/certs), then install.sh is re-run to start Caddy; same order in the drill; real recovery needs the read/write key.
SPEC 19 deploy bullet updated, changelog 1.16. Tests: tests/deploy/test_migrate.py (snapshot, skip when ahead, at head, restore undoes a dropped table and keeps WAL, corrupt snapshot refused), restart-failure stub case in test_release_script.py, unit/Caddyfile/restore.sh checks in test_deploy_config.py, health 503 cases in test_app.py.
On the VM these need install.sh re-run (migrate unit, Caddyfile, restore.sh are root-installed copies); a deploy alone ships app/migrate.py and the health check, and the old migrate unit would keep running plain alembic until then.

Review round 2, finding 8 (a half-applied migration leaves alembic_version at the old revision, so the next deploy's snapshot would overwrite the good copy with the broken DB). Coordinator decision, marker approach: app.migrate upgrade writes /var/lib/sound-sprouts/pre-migrate.db.failed (time, revision, error) when command.upgrade raises; while it exists snapshot and upgrade both refuse (SystemExit naming restore-snapshot and clear-failed), so the migrate unit fails and every deploy rolls back until an operator acts. restore-snapshot removes the marker after a successful restore; new 'clear-failed' subcommand removes it when the failed run changed nothing. restore.sh --force also removes the marker. DEPLOY.md 'A migration failed' rewritten for both paths and the layout table lists the marker; the .sound-sprouts.db-litestream path note (confirm with ls -a on the VM) is kept in the Restore section. SPEC 19 and changelog 1.16 mention the marker. Tests: failed migration then another deploy keeps the snapshot, clear-failed unblocks, main exits non-zero while blocked.

2026-11-11 owner: restore drill (#4) to be run by Claude over SSH on a fresh VM the owner creates; Stage 1 check (#5) done as a guided walkthrough.

2026-11-11 Stage 1 check (AC #5): on the deployed site the owner ran a say-it session on a phone against the approved goal; GET /api/children/1/sessions shows session 2 ended cleanly with attempt_count 20 (17 correct, 3 close), matching the owner's count, and a level_up suggestion (word to phrase) was created. Found during the walkthrough: the server has no LLM configured (POST confusion/analysis answers 503 analysis_llm_not_configured), see TASK-28.

2026-11-11 restore drill (AC #4) passed on a fresh VM (45.79.220.202, sound-sprouts-restore-test): restored counts equal production on every table, release deployed and healthy, restored data checked in the app over an SSH tunnel (no Cloudflare hostname). Logged in docs/DEPLOY.md Restore test log. Media restore path ran but had 0 files to test. Drill VM to be deleted after the owner confirms.

2026-11-11: drill VM deleted by the owner in Linode; nothing else was created for the drill (no DNS record, origin certificate or extra access key).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Stage 1 runs on the Linode VM: GitHub Actions deploys after CI (rsync, alembic, restart), uvicorn under systemd behind Caddy with Cloudflare Full (strict), Litestream to Object Storage and nightly rclone of media. Verified 2026-11-11: a restore drill on a fresh VM restored every table to production's counts and served the data (docs/DEPLOY.md Restore test log), and the owner ran a say-it session on a phone on the live site with all 20 attempts logged.
<!-- SECTION:FINAL_SUMMARY:END -->
