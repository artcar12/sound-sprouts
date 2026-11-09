---
id: TASK-21
title: PWA install and offline practice
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:30'
updated_date: '2026-11-09 00:07'
labels: []
milestone: m-4
dependencies: []
references:
  - docs/SPEC.md
ordinal: 21000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Manifest and service worker (SPEC.md sections 2, 21 Later).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The app installs as a PWA and a session can be practiced offline, with attempts synced later through the idempotent attempt API
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. SPEC 1.45: new 19.1 PWA and offline practice block (manifest, icons, hand-written service worker and its caching rules, update flow, install hint, offline practice, sync queue semantics), SPEC 2 platform row, 10 lifecycle, 18 on-device storage, 19 serving headers, changelog.
2. Tests first: queue (persist, order, timeout resend, 401 pause/resume, 422 kept as refused), outbox end marker, sync indicator, offline start message, install hint, SW routing rules and precache manifest builder, manifest vs style tokens; pytest for manifest, sw.js, icons, /rate no-store, /api/rate no-store, PDF no-store.
3. Server: .webmanifest content type, explicit no-cache for sw.js and the manifest, /rate/* SPA index no-store, /api/rate/* JSON no-store.
4. Icons: scripts/make_icons.py draws a sprout (SVG plus Pillow PNGs 180/192/512/maskable 512) into web/public/icons; manifest.webmanifest and iOS meta tags in index.html.
5. Service worker: web/src/pwa/sw.ts + rules.ts, built by a small Vite plugin (precache list from dist with content hashes, IIFE sw.js at the root); registration with update detection; reload prompt in parent mode only.
6. Offline practice: background API client without the global 401 handler; queue pauses on 401, keeps refused attempts, aborts hung posts; end call persisted and retried; media prefetched into memory at session start; local summary on the done screen; friendly offline start message; sync indicator in parent layout, kid gate menu and login page; caches cleared on sign-out.
7. make test, make build, commit, report.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Design decisions:
- Hand-written service worker (src/pwa/sw.ts) with no Workbox: no new dependency. A small Vite plugin builds it after the app, with the precache list (content hashes from dist) and version inlined. Routing lives in a pure rules.ts module, so tests read the caching rules directly.
- Caches: ss-shell-<version> (precache, old shells deleted on activate) and ss-media (network first, 5 s limit, at most 300 entries, only /api/media/<key> with no query and no Range). Never cached: /api/rate/*, /rate/*, other /api, non-GET, no-store or Vary * responses, the PDF. Navigations fall back to the shell except /rate/* and /api/*.
- Updates: a waiting worker shows a Reload banner in parent mode only; SKIP_WAITING and a reload happen only in the tab that pressed it, so kid sessions are never interrupted.
- Attempt queue kept in localStorage (not IndexedDB): the write is synchronous inside the tap and payloads are tiny. Background sends go through syncApi, a client without the global 401 handler, so a lapsed login never yanks kid mode to the login page; a 401 pauses the queue and the end call until the next sign-in (resumeOutbox).
- 422 or 404 tries move to a refused store (ss:attempts-refused:<id>) shown to the parent with Try again and Discard, rather than being dropped silently.
- The end call is persisted (ss:session-end:<id>) and retried with backoff; kid mode shows a local tally summary until the server summary arrives.
- Session media is copied into memory (object URLs, 60 MB cap) at session start, and the SW media cache also keeps it; both are cleared on sign-out. Nothing is written to storage for media beyond Cache Storage.
- Install hint and PWA strings live in the text dictionary (text/parent/pwa.ts).
- Offline screen reuses the empty-screen style class.
- No dependencies added.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
PWA install and offline practice (SPEC 1.45, 19.1). Manifest, sprout icons (scripts/make_icons.py), iOS tags; hand-written service worker built by a Vite plugin with shell precache and a household media cache cleared on sign-out; parent-only update banner; install hint in Settings. Offline practice: media prefetched at session start, taps queued durably with client_ids and replayed in order on online, app start and retry timer; end call queued with a local kid-mode summary; sync indicator (queued, last sync, errors, refused tries with retry and discard); 401 pauses until sign-in; friendly offline start screen. Server: manifest content type, no-cache for sw.js and manifest, no-store on /rate and /api/rate (middleware), tests/test_pwa.py and tests/api/test_no_store.py. Vitest covers queue, outbox, sync indicator, offline flows, install hint, SW rules and precache, manifest tokens. Owner still needs real-device checks (iOS and Android install, airplane-mode practice, update after deploy, iOS storage eviction).
<!-- SECTION:FINAL_SUMMARY:END -->
