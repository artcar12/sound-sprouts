---
id: TASK-37
title: PWA and media cache follow-ups
status: To Do
assignee: []
created_date: '2026-11-09 02:25'
labels:
  - follow-up
dependencies: []
priority: low
ordinal: 45000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Low findings and notes left after the TASK-21 review (range 21d5419..749e8e8, PASS). Findings:
1. web/src/pwa/sw.ts:91 (fetch in media()), web/src/offline/media.ts:53 (copyOne fetch) with app/api/media.py:41 (Cache-Control private, max-age=86400): both fetches use the default cache mode, so for 24 h the browser HTTP cache answers /api/media/<key> without reaching the server, including after sign-out and for a second household on the same device. SPEC 19.1 ("every media request still reaches the server household check") and SPEC 18 (media leaves the device on sign-out) claim more than holds. Either send private, no-cache (revalidate, check a 304 on ETag) or reword SPEC 18 and 19.1.
2. web/src/offline/media.ts:52-58: a copy still in flight when releaseMedia() runs is added afterwards, so an object URL outlives sign-out and counts toward the next session 60 MB cap. SPEC 18, SPEC 19.1.
3. web/src/session.tsx:69-74: no test drives the wiring that sign-out, an expired login and a 401 run releaseMedia() and clearMediaCache(). SPEC 20 (media authorization).
Notes from the same review and builder report:
4. Range requests are left to the network, so Safari audio on the network URL is silent offline when the in-memory copy was not made (8 s wait passed, 60 MB cap, failed fetch). Check on the iPad in airplane mode with large recordings (SPEC 19.1).
5. sw.ts media(): when the 5 s limit wins and the cache answers, a later rejection of the network promise is unhandled (console noise).
6. Navigations are cache-first from ss-shell-<version>, and a new worker takes over only after Reload in parent mode or when all tabs close, so a kid-mode tab keeps the previous shell across a deploy. Any change to the attempt batch, session start or end API must accept the previous shell payloads (else its queued tries come back 422 as refused tries). Needs a line in the deploy checklist (docs/DEPLOY.md).
7. No warning on sign-out when tries are still pending in the queue.
8. vite build warns that the single JS chunk is over 500 kB (865 kB).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Media responses are revalidated or the spec text is corrected so that SPEC 18 and 19.1 match what the browser HTTP cache really does after sign-out; a test or header assertion pins the chosen behaviour
- [ ] #2 A generation counter (or equivalent) in releaseMedia() stops an in-flight copy from creating an object URL afterwards, with a vitest that releases mid-copy
- [ ] #3 A vitest signs in, copies a file, then signs out (and separately gets an /api/auth/me 401) and asserts caches.delete("ss-media") ran, the object URL was revoked and mediaUrl(key) falls back to the network path
- [ ] #4 Offline recording playback for files without an in-memory copy is verified on a real iPad in airplane mode, or Range requests are answered from ss-media; result noted in SPEC 19.1
- [ ] #5 sw.ts media() handles a rejected late network promise without an unhandled rejection
- [ ] #6 docs/DEPLOY.md checklist says API changes must accept the previous shell payloads for a deploy cycle
- [ ] #7 Signing out with tries still queued shows a parent-facing warning (wording through the text dictionary, tested)
- [ ] #8 The main JS chunk is split (or the warning is consciously silenced with a note) so the build no longer warns
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Originating task: TASK-21 review Lows 1 to 3 and Notes for TASK-22, builder Outside the ticket. Owner on-device checklist in the TASK-21 builder report stays separate.
<!-- SECTION:NOTES:END -->
