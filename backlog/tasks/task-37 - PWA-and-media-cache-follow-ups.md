---
id: TASK-37
title: PWA and media cache follow-ups
status: Done
assignee:
  - '@claude'
created_date: '2026-11-09 02:25'
updated_date: '2026-11-09 14:19'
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
- [x] #1 Media responses are revalidated or the spec text is corrected so that SPEC 18 and 19.1 match what the browser HTTP cache really does after sign-out; a test or header assertion pins the chosen behaviour
- [x] #2 A generation counter (or equivalent) in releaseMedia() stops an in-flight copy from creating an object URL afterwards, with a vitest that releases mid-copy
- [x] #3 A vitest signs in, copies a file, then signs out (and separately gets an /api/auth/me 401) and asserts caches.delete("ss-media") ran, the object URL was revoked and mediaUrl(key) falls back to the network path
- [x] #4 Offline recording playback for files without an in-memory copy is verified on a real iPad in airplane mode, or Range requests are answered from ss-media; result noted in SPEC 19.1
- [x] #5 sw.ts media() handles a rejected late network promise without an unhandled rejection
- [x] #6 docs/DEPLOY.md checklist says API changes must accept the previous shell payloads for a deploy cycle
- [x] #7 Signing out with tries still queued shows a parent-facing warning (wording through the text dictionary, tested)
- [x] #8 The main JS chunk is split (or the warning is consciously silenced with a note) so the build no longer warns
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. #1 Server sends media private, no-cache with its ETag and answers If-None-Match with 304 after the household check (pytest: header, 304, weak and * matches, non-member 404 and anonymous 401 with the tag, Range 206). Both client fetches (sw media route, offline/media.ts copyOne) send cache: no-cache so a copy stored under the old max-age is revalidated too (vitests). SPEC 18, 19, 19.1 reworded.
2. #2 Generation counter in offline/media.ts: releaseMedia bumps it; a copy that finishes under an older generation makes no object URL and its worker stops (vitest releases mid-copy).
3. #3 session.test.tsx: sign in, copy a file, then sign out / an /api/auth/me 401 / a 401 from another call; asserts caches.delete(ss-media), revokeObjectURL, mediaUrl back on the network path.
4. #4 + #5 media() moved out of sw.ts into pwa/mediaRoute.ts with injected cache and fetch, unit tested. Range requests take the same network-first route; when the cache answers, a single bytes range is cut from the stored 200 into a 206, past the end is 416, several ranges get the whole file. Explicit catch on the late network promise.
5. #6 docs/DEPLOY.md Routine deploy: previous-shell payload rule.
6. #7 Parent Sign out with tries queued, an end pending or refused tries shows a ConfirmButton warning (Sign out anyway / Cancel), words in text/parent/pwa.ts (common part), tested.
7. #8 rolldown codeSplitting groups react and vendor in vite.config.ts; no lazy pages; all chunks precached.
8. SPEC 18, 19, 19.1, 20, v1.49, changelog. make test, make build, commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Originating task: TASK-21 review Lows 1 to 3 and Notes for TASK-22, builder Outside the ticket. Owner on-device checklist in the TASK-21 builder report stays separate.

Decisions:
- #1: kept the HTTP cache usable but always revalidated: server private, no-cache plus ETag; 304 handled in app/api/media.py after require_member (Starlette 1.9 FileResponse has no conditional handling; stat_result is passed so the ETag exists before sending). Clients also pass cache: no-cache, which forces a conditional request even for files a device stored under the old max-age=86400, so the fix holds from the first deploy rather than after 24 h.
- #4: Range requests go network first like every media GET (online they still reach the household check, the 206 is never stored) instead of cache first; the cache answers a Range only when the network fails or is slow, cut from the stored 200. Unparseable or multi-range headers get the whole file (allowed by RFC 9110). RequestInfo.range was removed from rules.ts since routing no longer looks at it. Not verified on an iPad: owner step in SPEC 19.1.
- #5: checked by removing the explicit catch: the test still passes, because Promise.race already attaches a rejection handler to the network promise, so the reviewer's late rejection was handled in practice. The explicit catch and the test now pin it regardless of how the race is refactored.
- #7: warning shows for queued tries, a pending session end, or refused tries; nothing waiting means sign-out at once as before. The Privacy page's sign-out after a household delete is unchanged (that household's queues are already cleared).
- #8: Vite 8 is rolldown, so build.rolldownOptions.output.codeSplitting groups (react, vendor) instead of rollup manualChunks. Result: index 279 kB, react 219 kB, vendor 391 kB, no warning. Lazy parent pages skipped: Recharts is only on ProgressPage but the vendor group would need a finer split for a lazy page to help, and every chunk is precached for the installed app anyway.
Validation: make test green (ruff, pytest 1380 passed, tsc, vitest 551 passed); make build without the chunk warning, dist/sw.js lists all five assets; make types no change.

Fix round 1 (reviewer Lows):
- Finding 1: pwa/mediaRoute.ts stores the 200 in ss-media best effort: a rejected cache.put (QuotaExceededError) or a failed delete in trimMedia is caught and the page still gets the server's 200. Two vitests (put rejects, nothing stored; trim delete rejects, file still answered). SPEC 19.1 says so.
- Finding 2: SPEC 18 now says a file stored before 1.49 under max-age=86400 can still answer a load outside the worker (uncontrolled first load, hard reload, no worker) for what is left of its 24 h, so a signed-out page can show such a picture for up to a day after that deploy; the 1.49 changelog line is narrowed to files stored after the release.
- Finding 3: docs/DEPLOY.md rule also keeps the answer fields the previous release reads (session start with its rounds, attempt batch answer, /api/media).
- Perf note taken: sliceRange reads the stored body with blob() and slices it instead of arrayBuffer(), so a disk-backed cached body is not copied whole into memory per Range request. Decision: mediaRoute.test.ts now runs in the vitest node environment (jsdom's Blob is not readable by Node's Response, and a worker has no DOM); src/test/setup.ts skips the history reset when there is no window.
- The page still waits for the store before it gets the 200 (reviewer's pre-existing note), left as is.
Validation: make test green on the first run (ruff, pytest 1380 passed, tsc, vitest 553 passed); make build without the chunk warning. SPEC stays 1.49 with a fix-round sentence in its changelog line.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Media is sent private, no-cache with its ETag and revalidated on every use (304 after the household check), both client fetches use cache: no-cache; in-flight copies are dropped after a release; sign-out, /api/auth/me 401 and other 401 wiring is tested; the worker's media route (pwa/mediaRoute.ts) answers Range requests from ss-media offline as 206 and catches the late network rejection; DEPLOY.md has the previous-shell payload rule; sign-out warns when tries are still on the device; the build splits react and vendor chunks with no size warning. SPEC 1.49. Verified with make test (pytest 1380, vitest 551) and make build. Owner step left: play a large recording offline on an iPad in airplane mode without its in-memory copy.
<!-- SECTION:FINAL_SUMMARY:END -->
