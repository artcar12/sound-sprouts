---
id: TASK-8
title: Deploy and restore test
status: To Do
assignee: []
created_date: '2026-11-05 19:29'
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
- [ ] #1 GitHub Actions deploys to the Linode VM after CI passes: rsync over SSH, alembic upgrade head, systemctl restart sound-sprouts; Actions holds only the deploy SSH key
- [ ] #2 uvicorn runs under systemd behind Caddy; Cloudflare proxies DNS with Full (strict) TLS; .env on the server is readable only by the service user
- [ ] #3 Litestream replicates SQLite continuously to Linode Object Storage and rclone syncs media nightly
- [ ] #4 A restore from Object Storage to a fresh VM is performed and documented, and the restored app serves the restored data
- [ ] #5 A parent can set up the child, approve targets, and run a say-it or minimal pairs session on a phone or iPad with every attempt logged, on the deployed site (Stage 1 done when)
<!-- AC:END -->
