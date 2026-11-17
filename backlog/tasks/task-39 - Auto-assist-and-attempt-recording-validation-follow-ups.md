---
id: TASK-39
title: Auto-assist and attempt recording validation follow-ups
status: To Do
assignee:
  - '@claude'
created_date: '2026-11-09 02:26'
updated_date: '2026-11-17 00:39'
labels:
  - follow-up
dependencies:
  - TASK-19
documentation:
  - doc-1
  - doc-3
  - doc-4
priority: low
ordinal: 47000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Notes left after the TASK-20 review (rounds 1 to 3, final PASS) and builder report. Round 1 findings 1 to 3 and the migration Critical are fixed; these remain:
1. app/api/sessions.py:343-350 (_validate): any household audio kind (word_recording, probe, confusion_audio, ...) is accepted as an attempt recording_key. delete_child then deletes that media, so a parent word_recording attached to an attempt would be deleted with the child. SPEC 15 Recordings, SPEC 18. Pre-existing, not introduced by TASK-20.
2. Kid mode does not record tries, so even with a provider configured no suggestion is made in the real app. The server half (upload route, recording_key on attempts) is ready. This is a separate feature with its own privacy call (recording the child voice on every try; SPEC 15 notes it, SPEC 18 data minimisation): MediaRecorder per item, offline-safe blob queue next to the attempt queue, upload before the attempt is posted. Only for children opted in to auto-assist.
3. Upload-then-attach is where orphans come from; consider rejecting uploads to an ended session (reviewer note for whoever builds try capture).
4. Recording retention for attempt recordings now exists through TASK-22 retention; confirm the three child-voice kinds include attempt_recording and the kid-mode capture respects it.
Do not start item 2 before the owner has made the privacy call and TASK-19 (Azure provider) is decided; keep it as a plan-first task.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 recording_key on an attempt is accepted only for kind attempt_recording of the same household and child (422 otherwise), with a test that a parent word_recording named by an attempt is refused and is not removed by delete_child
- [ ] #2 Kid mode try capture has a written plan agreed by the owner (privacy call, opt-in only, offline queue, upload before attempt, retention) before any code; after the plan is approved it is built and tested for opted-in children only
- [x] #3 Uploads to an ended session are refused with a Problem code (tested)
- [x] #4 The TASK-22 retention job is shown by test to clear attempt_recording files and keys captured by kid mode
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. AC #1: _validate_recording in app/api/sessions.py: recording_key must be MediaFile kind attempt_recording, same household, child_id == session's child; refused 422 invalid_attempt_recording (new code, both term sets) only when every other field is valid. delete_child and child_media (export) take only attempt_recording media named by attempts, so legacy attempt rows naming a parent model keep it.
2. AC #3: upload route refuses an ended session with 409 session_ended (after the recording_disabled check); attempts to ended sessions unchanged.
3. AC #4: pytest in tests/api/test_retention.py through the real upload route, attachment and fake assessor, then the job.
4. AC #2: plan only, docs/plans/kid-mode-try-capture.md, linked from SPEC 15; no capture code.
5. Tests first (tests/api/test_attempt_recordings.py), SPEC 15/18/20, 1.51, make types, make test, commit.

## AC2 try capture plan (draft rev 1, awaiting owner approval)

Plan only. No capture code until the owner answers D1 to D12 below. Builds on docs/plans/kid-mode-try-capture.md (TASK-39 round 0); this plan supersedes it where they differ, and the doc is brought in line in the build commit. Context as of 2026-11-11: the owner's household is the only user, signup stays closed (TASK-22 parked); production has no LLM configured, which this feature does not depend on (auto-assist uses the speech assessor, not the LLM).

### Current system (checked 2026-11-11)
- Server: POST /api/sessions/{id}/recordings (upload_attempt_recording, app/api/sessions.py) stores MediaFile kind attempt_recording with child_id; 422 recording_disabled when Child.record_attempts is off (checked first), 409 session_ended before and after the read (rollback removes the file). It does NOT check auto_assist or the assessor today. log_attempts answers 422 invalid_attempt_recording when only a recording_key is wrong. The auto-assist gate assesses only parent-scored attempts with the child's own attempt_recording, provider ready. A new session start closes any open session for the child.
- Child flags: Child.auto_assist default off, Child.record_attempts default ON, both checkboxes in parent/ChildForm.tsx with term.autoAssist.* and term.recordAttempts.* keys in text/plain.ts and text/clinical.ts.
- Provider: AUTO_ASSIST_PROVIDER none (default) | fake | azure (refuses to start until TASK-19, To Do). No environment flag separates dev from production; fake is allowed anywhere.
- Retention: app/retention.py CHILD_VOICE_KINDS includes attempt_recording; age from MediaFile.created_at; clears Attempt.recording_key and keeps the attempt (AC #4 test).
- Web: kid/KidMode.tsx start tap primes audio, then POSTs the session; scored tries go to AttemptQueue (kid/attemptQueue.ts: items in memory, persisted with save() to ss:attempts:<id>); kid/outbox.ts owns queues outside any screen, posts the end after the queue drains, and recoverStoredAttempts runs at app start; 409 is retried generically. parent/recorder.ts has pickRecorderMime (iOS mp4/aac first, webm elsewhere) and recordingSupported(). No IndexedDB in web/src. Sign-out clears the media cache, keeps the attempt queue; household delete calls forgetSessions (PrivacyPage.tsx).
- Activities: SayIt (child says the word, parent scores via ScoreBar), MinimalPairs (child says or points), Listening (exposures, result null).

### Precondition change (owner to confirm)
The task description says not to start item 2 until the privacy call is made and TASK-19 is decided. Approving this plan with D4 = "build now" lifts that precondition for code built behind the fake provider only; D4 = "wait" keeps it. Either way the plan, the server gate and the tests are the same.

### Owner decisions (recommended default in brackets where there is one)
- D1 Privacy call: record the child's voice on every recorded try at all? [Yes, only for a child with the scoring helper on, Record tries on and a provider ready; the server refuses uploads otherwise.]
- D2 Consent: with only your own household using the app and signup closed, is your own opt-in in the child form enough for now, with verifiable parental consent (TASK-22 AC #8, parked) a release-gate item that must be recorded before any invited family can turn the scoring helper on? [Yes.]
- D3 Provider: record only while a provider is ready, or also with none so you can listen back? [Only while ready.]
- D4 Timing, no default: (a) build now behind the fake provider, accepting possible rework when TASK-19 fixes the provider's audio format and data terms (Azure short-audio REST takes WAV PCM or OGG Opus; the browser gives webm/Opus on Chrome and mp4/AAC on iOS, so either the server transcodes or the client captures PCM); or (b) wait until TASK-19 has checked Azure's input formats and data terms, then build.
- D5 Minimal pairs: [never record MinimalPairs]. Alternative: record every scored item, at the cost of recording room noise or other voices when the child points, sending that to the provider, and producing "not yet" suggestions against your "correct" that pull percent agreement and kappa down for every pair round. (A third option, record only when you mark the item as said, adds a tap and is not recommended.)
- D6 Limits: [8 s cap per clip; 20 MB of unsent clips per device; unsent clips older than 7 days dropped; the try itself is never dropped].
- D7a Sign-out: [delete unsent clips; the tries stay and are sent without recordings].
- D7b Login lapse (401 expiry, same parent at home): [keep clips until the next sign-in, still subject to the 7-day and 20 MB rules].
- D8 Offline session then next start: any new session start closes the open one, and uploads to a closed session answer 409 session_ended. After an airplane-mode session, tapping Let's play right away usually starts the new session before the old clips upload, so every clip of the offline session would be lost; two devices for one child do the same. Options: (a) [bounded wait before start: kid mode waits up to 5 s for pending clip uploads of the child's earlier sessions, then starts anyway]; (b) server grace window (uploads accepted for N hours after the end); (c) accept the loss.
- D9 Child-facing indicator: [none; the browser's mic indicator shows anyway].
- D10 Listen back from the attempt list: [not in this AC; follow-up if wanted].
- D11 Retention when the scoring helper is turned on and the household keeps recordings until deleted, no default: (a) hint only, linking to the retention setting and suggesting 90 days; (b) set 90 days automatically when the helper is turned on, shown in the form and undoable.
- D12 Fake provider on the home server: fake + scoring helper on records and stores a real child's voice (suggestions are meaningless). [Refuse: at startup, AUTO_ASSIST_PROVIDER=fake needs AUTO_ASSIST_FAKE_OK=1 (set by tests and make dev), otherwise the app stops with an error saying fake records real audio.] Alternative: allow it and only document it in docs/DEPLOY.md.

### Server authority (opt-in enforced on the server)
- upload_attempt_recording refuses with 422 recording_disabled, checked first, unless child.record_attempts and child.auto_assist and assessor.ready. So a session started before the parent turns the helper off, a stale cached build or any other client stores nothing once either switch is off or the provider is none. Reuses the code the uploader already handles (drop clip, stop capture for the session).
- SessionStart gains capture_tries: bool, the same three-way condition, a bare boolean. It only spares the client from opening the mic when the server would refuse anyway; the server stays the authority.
- D12 startup guard in app/speech/assess.py / app/config.py, if chosen.
- make types for the schema change.

### Opt-in (per child, default off)
- The opt-in switch stays Child.auto_assist (default off) in the child's edit form (parent mode, ChildForm "Scoring helper" fieldset). Record tries (default on) is the off switch that also stops capture. No new setting; ChildSettings untouched.
- Copy, both term sets, text dictionary only (text.test.tsx key parity): term.autoAssist.toggleHint says each recorded try is recorded during practice (a few seconds, the child's turn only), sent to the scoring service named in the privacy policy, kept for the household retention window, and that the app's own playback is never recorded but voices in the room during the child's turn are. term.recordAttempts.toggleHint gains "recordings are made only while the scoring helper is on" (now true at the API). New keys: term.autoAssist.retentionHint (D11), kid.mic.* for the start-screen parent card and the mic-blocked note. text/policy.ts and the Privacy page "On this device" list gain the clip store and the room-voices sentence.

### Mic permission and fallback (kid mode)
- Only when the child's capture_tries is known true. The session start answer carries it, but the prompt must not land in front of the child, so the mic is acquired on the start screen before Let's play: KidMode fetches the child's capture state with the existing child read (ChildOut already has auto_assist and record_attempts; ready comes from a neutral GET field added to the child read or from the last SessionStart, decided in step 2) and, when capture is on and the device has no granted permission (navigator.permissions query where supported, else a per-device ss:mic-ok flag), shows a parent card: what is recorded, when, where it goes, retention, how to turn it off, with an "Allow microphone" button that calls getUserMedia in the parent's hands. Let's play stays available; skipping the card means this session records nothing.
- If the stream is not yet held at Let's play (granted earlier, new page load), getUserMedia is called in the start tap before the session POST; with permission already granted no prompt shows. If a prompt would show (iOS home-screen PWAs have re-prompted per launch), the step 1 spike decides whether the card must show every launch on that device.
- Denied, unsupported (recordingSupported() false), NotFoundError or recorder error: the session runs exactly as today without recordings, nothing shows in kid mode, the next start card shows the parent a one-line mic-blocked note (with how to re-enable on iOS: Settings). Not retried within the session.
- Track lifecycle: a track that ends or stays muted over 2 s (call, Siri, another app taking the mic), a pagehide, visibility hidden over 30 s, the parent gate opening or kid mode unmounting stops all tracks and ends capture for the rest of the session; tries are logged without keys and the parent sees the mic-blocked note at the next start. No resume within a session (keeps the state machine small; the next session re-acquires).
- Stream lifetime: build step 1 is a device spike (iPhone Safari tab and home-screen PWA, iPad, Android Chrome) on (i) whether an open mic lowers or reroutes TTS and parent-recording playback (iOS play-and-record) and (ii) how often each re-prompts. If (i) happens, the track is acquired per item after the model finishes and stopped at the score tap; otherwise one stream per session.

### Capture UX per activity (no added friction)
- New kid/tryCapture.ts (useTryCapture) owned by KidMode, passed through ActivityEnv as two neutral callbacks, turnStarts() and turnEnds(clientId | null). Activities hold no recorder state and show nothing; the kid-mode source scan stays clean.
- SayIt: the turn starts when the item is shown and no model is playing; a model play discards the current clip and the turn restarts when playback ends, so the app's own playback is never recorded. Voices in the room during the child's turn (a parent coaching, a sibling, the TV) are recorded; copy and SPEC say so. Ends on the first ScoreBar tap; the error-type second tap does not extend it. Isolation and syllable levels included.
- MinimalPairs: per D5, recommended never. Listening: never.
- Clip rules: cap per D6; under 300 ms or empty is dropped. The score tap never waits: the attempt is queued synchronously as today and the clip attaches by client_id when the recorder's stop event fires.
- Never records between items, on feedback or reward screens, the gated parent menu, parent mode or the rater page.

### Offline queue (upload before attempt)
- Clip store: IndexedDB ss-capture, store clips, key client_id, value {client_id, session_id, child_id, blob, type, created_at, tries}. No word, no name. Opened only when capture is on. IndexedDB unavailable or quota error: clip dropped.
- Attempt marker: a local-only pending_clip: true on the queued attempt (stripped before posting). Cleared at once through the queue when the recorder errors, the clip is dropped (too short, cap, quota) or the IndexedDB write fails.
- AttemptQueue gains setRecording(clientId, key | null): updates the in-memory item (key set, pending_clip cleared) and calls save(). The uploader uses only this, never a storage-only write.
- Upload step in the shared drain (AttemptQueue.flush, used by the outbox and recoverStoredAttempts), so queues drained after kid mode closes also upload first. Before each batch post, for each pending_clip attempt: if this page has a live recorder for that session, wait for its write (up to 2 s); otherwise (recovery, other tab, killed page) a missing clip means none at once, setRecording(id, null). Then upload, setRecording(id, key), delete the clip, post the batch. A reload between upload and post resends the stored key without a second upload.
- Upload answers: 201 key stored; network, 5xx, 408, 429 retried with the queue backoff, at most 3 tries per clip (tries kept in the record), then setRecording(id, null) and the clip deleted; 401 pauses as today, clip waits (D7b); 409 session_ended final, clip dropped, attempt sent without a key (the uploader checks the code so the generic 409 retry never applies); 422 recording_disabled: clip dropped, the session's other clips dropped, capture stops for the session; 413, 415 clip dropped; 403, 404 whole queue moves to refused as today and its clips are deleted.
- Batch 422 invalid_attempt_recording: resend once with recording keys removed instead of the per-attempt refused path.
- Start after an offline session (D8 a): before POST /children/{id}/sessions, KidMode waits up to 5 s (like keepMediaOffline) for the outbox to finish uploading clips of that child's earlier sessions (clips carry child_id), then starts regardless.
- Session end: the outbox already posts the end only after the queue, uploads included, is empty.
- Storage limits per D6: oldest clip dropped first, clips over 7 days dropped at app start and before each drain, through setRecording(id, null). Attempts are never dropped for audio reasons.
- Cleanup: forgetSessions (household delete) deletes those sessions' clips; refused-tries Discard deletes them; sign-out deletes all clips (D7a, next to clearMediaCache in session.tsx); 401 expiry keeps them (D7b); child delete on another device is covered by the 404 refused path.

### Retention, export, delete
- Uploads are attempt_recording media with child_id, so retention (CHILD_VOICE_KINDS), child and household export, child delete and household delete already cover them, attached or not. Only the upload gate above changes on the server. Retention age counts from upload; with the 7-day device rule a clip can outlive the window by at most 7 days, stated in SPEC 17/18 and the policy.
- Device: the clip store, ss:mic-ok and the mic-blocked note flag are listed under SPEC 18 "On the device" and removed by the cleanup above. Backups and the 90-day media-deleted window apply as for every recording.

### Test plan
pytest:
- Upload refused 422 recording_disabled, nothing stored, for auto_assist off, provider none and record_attempts off (each alone), and accepted only when all hold; a session started with capture on, then auto_assist turned off, refuses the next upload.
- capture_tries in SessionStart for all 8 combinations, true only when all three hold, a bare boolean; the auto/assess key scan still passes.
- D12 if chosen: fake without AUTO_ASSIST_FAKE_OK refuses to start.
- End to end with FakeAssessor: upload a FAKE:close clip, post the batch naming it, suggestion stored, Attempt.result untouched; retention clears clip and key.
vitest (fake getUserMedia, MediaRecorder, MediaStreamTrack events; fake-indexeddb as a dev dependency via npm install --before, SPEC 20):
- capture off: getUserMedia never called, ss-capture never opened, no card.
- Start-screen card: shown only when capture is on and permission not granted; Allow calls getUserMedia before Let's play; skip means no recording that session.
- One clip per scored SayIt item, none for MinimalPairs (D5) and Listening, none during model playback (restart after), stop on the first score tap and at the cap.
- Track ended or muted mid-item, pagehide, 30 s hidden, gate open, unmount: tracks stop, capture ends for the session, tries logged without keys, mic-blocked note next start.
- Mic denied, unsupported, recorder error, IndexedDB write failure: pending_clip cleared at once, nothing in kid mode.
- Recovery with pending_clip and no clip and no live recorder: posted without waiting.
- setRecording survives a later add() (the key is not lost).
- Upload before post, reload between upload and post, drain by the outbox after kid mode closes and by recoverStoredAttempts.
- Every upload answer above, including 409 not retried and 422 recording_disabled stopping capture.
- Batch 422 invalid_attempt_recording resent without keys, nothing refused.
- D8 a: start waits for the child's earlier clips (up to 5 s), then starts; old clips land before the new session closes the old one.
- 20 MB and 7-day rules drop audio, never the attempt.
- forgetSessions, Discard, sign-out delete clips; 401 expiry keeps them.
- Kid-mode source scan and the opted-in screen and call scan still pass; text key parity.
Owner device checks: card and mic prompt on iPhone Safari tab and home-screen PWA (re-prompt per launch?), iPad, Android Chrome; a denied prompt and recovering from it; TTS and parent-recording volume with the mic open; airplane-mode session then Let's play right away; a phone call mid-session; clip quality with the phone held by a parent.

### SPEC and docs to update
- 6 (SessionStart.capture_tries), 10 (attempt flow: clip attach before batch post, bounded wait before start, end after uploads), 15 (server upload gate on auto_assist and ready; capture rules per activity; capture_tries is the one auto-assist-derived field kid mode receives, a bare boolean that only says whether to open the mic, never shown and never feedback, which is why the never-child-facing rule still holds; room voices are recorded), 17 (recorder MIME reuse, clip cap, provider format note from TASK-19), 18 ("On the device": ss-capture, ss:mic-ok, mic-blocked note flag; sign-out deletes clips, expiry keeps them; data minimisation sentence naming the server gate; release-gate bullet "verifiable parental consent recorded before any invited family can turn on the scoring helper"), 19.1 (upload answers table), 20 (tests), changelog bump.
- docs/COPPA.md: section 2 attempt recordings row (recorded in kid mode for opted-in children, server-enforced, room voices included), checklist line for consent before an invited family enables the scoring helper (TASK-22 AC #8).
- docs/DEPLOY.md: AUTO_ASSIST_PROVIDER values and the D12 rule.
- text/policy.ts on-device and scoring helper wording; docs/plans/kid-mode-try-capture.md marked done.

### Build order (after approval)
1. Device spike (mic and playback, re-prompts), notes only. 2. Server upload gate, capture_tries, D12 guard, pytest, make types. 3. If D4 = a: proceed; if b: wait for TASK-19 format check before step 4. 4. Clip store, setRecording and uploader in attemptQueue/outbox, bounded start wait, vitest. 5. useTryCapture, activity hooks, start-screen card, copy. 6. Cleanup paths. 7. SPEC, COPPA, DEPLOY, policy; make test twice; reviewer session.

### Out of scope
The Azure provider, its formats and data terms (TASK-19); the consent method and record (TASK-22 AC #8); parent listen-back (D10); confusion-log audio and intelligibility probes (parent-initiated); child-facing feedback from suggestions; a server grace window for ended sessions (unless D8 = b); background upload through the service worker (uploads run while the app is open, like attempts); anything needing the LLM.

### Revision 1 (plan review FAIL, comment #1, 12 findings)
1. High, server-side opt-in: fixed. The upload route refuses 422 recording_disabled unless record_attempts, auto_assist and assessor.ready; pytest per switch and for a mid-session switch-off; SPEC 15/18 and COPPA row say so.
2. Medium, D4 vs precondition: fixed. D4 is neutral (build now with format rework risk vs wait), the precondition change is stated, a format line and a build-order gate are added, D12 handles fake on the home server.
3. Medium, D8 loss: fixed. Loss case stated, options a/b/c, recommended bounded 5 s wait before start, with a vitest.
4. Medium, mic prompt before the child: fixed. Mic acquired from a parent card on the start screen before Let's play; re-prompt frequency in the spike; denied and re-prompt cases in device checks.
5. Medium, privacy overclaim: fixed. Wording is now "the app's own playback is never recorded; voices in the room during the child's turn are", in copy, SPEC 15 and COPPA.
6. Medium, D5 default: fixed. Recommended never record MinimalPairs; every-item alternative with its agreement cost stated.
7. Medium, wrong consent reference: fixed. Cites TASK-22 AC #8; SPEC 18 release-gate bullet and COPPA checklist line added.
8. Low, pending_clip without writer: fixed. Cleared at once on recorder or write failure; no wait without a live recorder; tests for both.
9. Low, attach through the queue: fixed. AttemptQueue.setRecording updates memory and saves; test that a later add keeps the key.
10. Low, mic lifecycle: fixed. Ended or muted track ends capture for the session with the parent note; no resume; vitest for a track end mid-item.
11. Low, D7 and D11 framing: fixed. D7 split into sign-out (delete) and expiry (keep); D11 has hint vs automatic 90 days with no default, and "changing the retention default" no longer pre-answers it in scope.
12. Low, never-child-facing meaning: fixed. SPEC 15 states capture_tries is the one auto-assist-derived field and why it is not feedback; pytest asserts a bare boolean; the mic-blocked note key is listed under SPEC 18 "On the device".
Also from 2026-11-11 facts: only the owner's household uses the app and signup is closed (D2 reworded); no LLM in production, which this feature does not use.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Originating task: TASK-20 review round 1 finding 4 note (pre-existing recording_key kinds), Notes for TASK-19/21/22, builder Outside the ticket (kid mode does not record tries). TASK-19 and TASK-27 stay the owner provider decisions.

Built AC #1, #3, #4; AC #2 is plan only and stays unchecked: docs/plans/kid-mode-try-capture.md (linked from SPEC 15) awaits the owner's approval and the TASK-19 provider decision. Task stays In Progress for that.
Decisions:
- #1 new code invalid_attempt_recording (422), used only when every other field of the batch is valid (otherwise invalid_attempts), so a client can resend the tries without keys. Rule: kind attempt_recording, same household, MediaFile.child_id == the session's child (any of the child's sessions, not only this session). A row naming no child (pre-e2b6 unattached) is refused.
- #1 delete_child and data_rights.child_media (child export) relied on the loose rule: an older attempt naming a parent word_recording would have deleted/exported it. Both now take only attempt_recording media named by attempts (test with a planted legacy attempt). The auto-assist gate keeps its own kind check; the word_recording case moved from the parametrized gate test to a planted-row test.
- #3 409 session_ended on POST /sessions/{id}/recordings once ended_at is set (end call or next start). recording_disabled is checked first. Attempts to ended sessions are unchanged (test posts late attempts, one naming an upload made before the end). Note for capture: the attempt queue retries 409 generically, so the future uploader must treat session_ended as final (in the plan).
- #4 test_retention_clears_attempt_recordings_from_upload_and_attachment: two uploads attached by a batch and assessed by FakeAssessor, plus one unattached upload; 30-day window; job removes 3 files and rows, clears keys, keeps attempts, parent results and suggestions.
- SPEC 1.51: 15, 18 (delete), 20, changelog. make types regenerated schema.d.ts and serverCodes.ts.
Validation: make test run 1: ruff clean, pytest 1417, tsc clean, vitest 566/567 (known children.test.tsx flake); run 2 all green, vitest 567/567.

Fix round 1 (review PASS, two Lows):
- Finding 1: delete_child and data_rights.child_media take a legacy-named attempt_recording only when MediaFile.child_id is this child or null, so a sibling's try named by a pre-TASK-39 attempt stays with the sibling and is left out of this child's export. Test test_an_attempt_from_before_the_rule_naming_a_siblings_recording_keeps_it.
- Finding 2: the upload route refreshes the session after store_upload and checks ended_at again before the commit; if ended it rolls back (app.media removes the file written in the transaction) and answers 409 session_ended. Test test_a_session_ended_while_the_upload_is_read_stores_nothing monkeypatches store_upload to end the session on another connection after the read.
- SPEC 15, 18, 20 and a fix-round note under 1.51. API unchanged, make types not needed.
Validation: make test run 1 green: ruff clean, pytest 1419, tsc clean, vitest 567/567.

Fix round 2 (23e17f7): regenerated web/src/api/schema.d.ts after the round 1 docstring rewrap of upload_attempt_recording (CI make types-check would have failed), reflowed that docstring, made the SPEC 18 delete bullet's wording for older attempts' attempt_recording media plain (same meaning). make types-check passes; make test passed first run: ruff clean, pytest 1419, tsc, vitest 567.

2026-11-11 owner approved the AC2 plan (after review round 2 PASS, 3b6f938): D1 D2 D3 D5 D6 D7 D8(a) D9 D10 D12 take the recommended answers; D4 = (b) wait until TASK-19 has checked Azure's input formats and data terms, then build; D11 = (b) set 90 days automatically when the scoring helper is turned on, shown in the form and undoable. No capture code until TASK-19 is done; AC #2 stays unchecked until the build is done and tested.

TASK-109 (2026-11-16): the docs moved into Backlog. docs/SPEC.md is doc-1 ("SPEC n" means doc-1 section n), docs/DEPLOY.md is doc-2, docs/COPPA.md is doc-3, docs/plans/kid-mode-try-capture.md is doc-4. Paths to those files above refer to these docs.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @reviewer
created: 2026-11-11 16:01
---
Plan review (AC2 try capture plan, commit 89257b4), reviewer session. Checked against app/api/sessions.py, app/auto_assist.py, app/models/tables.py, app/speech/assess.py, app/retention.py, app/media.py, web/src/kid/{KidMode,attemptQueue,outbox}.ts(x), web/src/activities/*, web/src/parent/{ChildForm,PrivacyPage,recorder}, web/src/pwa, SPEC 15/18/20, docs/COPPA.md, TASK-19/22/36.

Verified correct: upload route order (422 recording_disabled first, 409 session_ended before and after the read, rollback); log_attempts 422 invalid_attempt_recording only when the rest is valid; gate (auto_assist, ready, scorer parent, attempt_recording of the household); Child.auto_assist default off, record_attempts default on, both in ChildForm; provider none|fake|azure with azure refusing to start; retention CHILD_VOICE_KINDS and created_at age; attemptQueue retries 409 generically; outbox drains before posting the end and recoverStoredAttempts runs at app start; no IndexedDB in web/src; forgetSessions called from PrivacyPage household delete; pickRecorderMime puts iOS first; key scan at tests/api/test_auto_assist.py:613 checks "auto"/"assess" substrings; next session start closes any open session for the child (start_session).

Findings:

1. High (privacy, opt-in enforced only on the client). The plan says "Server side needs no change", and capture_tries is decided once at session start. The upload route checks only record_attempts (default on), not auto_assist or assessor.ready. So a session started before the parent turns the scoring helper off keeps recording and uploading the child's voice for the rest of that session; a stale cached build or any client can upload while auto_assist is off; and the new record_attempts hint ("recordings are made only while the scoring helper is on") would be untrue at the API. Data minimisation (SPEC 18, COPPA.md 312.7) needs the server to be the authority. Fix: upload_attempt_recording refuses unless child.auto_assist and assessor.ready (reuse 422 recording_disabled, checked first, so the plan's uploader already stops capture and drops the session's clips on it); pytest for auto_assist off and provider none; SPEC 15/18 and the COPPA.md row say the server refuses.

2. Medium (D4 contradicts the task's own precondition and risks rework). TASK-39's description says not to start item 2 until the privacy call is made and TASK-19 is decided; D4 recommends building now. The provider also decides the audio format: Azure's short-audio REST takes WAV PCM or OGG Opus, while pickRecorderMime yields webm (Chrome) and mp4/aac (iOS), so either the server transcodes or the client captures PCM, and TASK-19 data terms may change what may be captured at all. Also, "nothing records in production until azure exists" is only true while production runs AUTO_ASSIST_PROVIDER=none: fake is allowed in any environment, and fake plus auto_assist on would record a real child at home and store it. Fix: frame D4 neutrally as "build now (accepting possible format rework) vs wait for TASK-19", state the precondition change, add a format line (verify Azure input formats in TASK-19 before step 3), and either refuse fake outside dev/test or say plainly that setting fake on the home server records real audio.

3. Medium (D8 default loses clips in the normal offline flow; question framed with a biased default). Any next start for the child closes the open session server-side. After an airplane-mode session, opening the app and tapping Let's play right away races recoverStoredAttempts: the start POST usually lands before the old queue's uploads, so every clip from the offline session gets 409 and is dropped. Two devices for one child do the same. Fix: before POST /children/{id}/sessions, kid mode waits (bounded, a few seconds, like keepMediaOffline) for pending clip uploads of that child's earlier sessions, then starts; test it. Present D8 with the loss case stated, and options "bounded wait before start (recommended)", "server grace window", "accept loss".

4. Medium (mic prompt lands in front of the child). getUserMedia runs after the session POST, i.e. on the first item, with the child holding the device; a child can tap Allow or Deny, and a Deny is sticky (iOS needs Settings to undo). Home-screen PWAs on iOS have historically re-prompted per launch, so this can recur. Fix: acquire the mic on the start screen from the parent card ("Allow microphone" button) before Let's play, so the prompt is answered in the parent context; record the device result in the step 1 spike (tab vs home-screen PWA, re-prompt frequency); add the denied/re-prompt cases to owner device checks.

5. Medium (overclaim in privacy copy). "A parent's or TTS voice is never captured" is only true for app playback. A parent coaching aloud, a sibling or the TV during the child's turn are recorded and sent to the provider. Copy, SPEC 15 and the COPPA.md row must say "the app's own playback is never recorded; voices in the room during the child's turn are". Fix: correct the wording in the plan and the hint copy; no code change.

6. Medium (D5 recommended default works against data minimisation and the agreement stats). Recording pointed MinimalPairs answers captures room noise or other voices, sends it to the provider and produces "not yet" suggestions against the parent's correct, dragging percent agreement and kappa down for every pair round. Fix: recommend "never record MinimalPairs" (or record only when the parent marks the item as said), and present "every item" as the alternative with its cost to agreement stated.

7. Medium (wrong reference, missing release gate). D2 cites "COPPA consent step ... (TASK-36 AC #5)"; TASK-36 AC #5 is the no-recordings switch (done) and TASK-36 is closed; the consent record moved to TASK-22 (parked). The SPEC 18 "Before inviting other families" list has no item that blocks turning auto-assist capture on for an invited family. Fix: cite TASK-22, and add to the plan's SPEC 18 changes a release-gate bullet "verifiable consent recorded before any invited family can turn on the scoring helper", plus a COPPA.md checklist line.

8. Low (pending_clip with no clip). "Wait up to 2 s for a clip still being written" assumes a writer exists. After a kill between the score tap and the IndexedDB write, after an IndexedDB quota error, or on a recovering tab, there is none, and every drain would pay the wait. Fix: clear pending_clip when the recorder errors or the write fails; on recovery (no live recorder for that session) treat a missing clip as none at once; test both.

9. Low (attach must go through the queue). "Attach writes recording_key into the stored attempt in localStorage": AttemptQueue holds items in memory and rewrites storage from them, so a storage-only write is lost on the next add. Fix: specify a queue method that updates the in-memory item and persists, used by the drain-time uploader.

10. Low (mic lifecycle gaps). Tracks stop after 30 s hidden, but the plan does not say whether capture resumes on return (and "never retried within the session" suggests not); iOS also mutes or ends the track on a call or Siri. Fix: state that a stopped or ended track ends capture for the session (tries logged without keys, parent note), handle track "ended"/"mute" events, and add a vitest for track end mid-item.

11. Low (D7 and D11 framing). Deleting clips on 401 expiry throws away an offline session's audio whenever a login lapses at home, which is a different case from sign-out on a shared device; and "changing the retention default" is ruled out of scope, which pre-answers D11. Fix: split D7 into sign-out (delete) and expiry (keep until the next sign-in, the 7-day rule still applies); add a D11 option "set 90 days automatically when the scoring helper is turned on (shown, undoable)" next to "hint only", without a pre-picked default.

12. Low (SPEC 15 never-child-facing). capture_tries is an auto-assist decision in the session start payload; naming it neutrally passes the key scan but changes what the rule means. Fix: SPEC 15 states explicitly that capture_tries is the one auto-assist-derived field kid mode receives and why it is not feedback, and the API test asserts it is a bare boolean. Also list the "mic blocked" note key in SPEC 18 "On the device".

Verdict: FAIL, needs a revision round (finding 1 must be fixed in the plan; 2 to 7 change owner questions or copy).
---

author: @reviewer
created: 2026-11-11 16:07
---
Plan review round 2 (AC2 try capture plan rev 1, commit dfdfdd9), reviewer session. Checked against the code, not the revision note.

Round 1 findings, all fixed in the plan:
1. High, server-side opt-in: fixed. The plan now gates upload_attempt_recording on record_attempts, auto_assist and assessor.ready (422 recording_disabled, checked first), and has a pytest per switch plus a mid-session switch-off. The "Current system" line that the route does not check auto_assist today is correct (app/api/sessions.py:406).
2. Medium, D4: fixed. Neutral (a) or (b), the precondition change is stated, a format line and a build-order gate (step 3) are there. D12 covers fake on the home server; it is true that config has no dev/production flag and make_assessor accepts fake anywhere.
3. Medium, D8: fixed. The loss case is stated, options a/b/c, a bounded 5 s wait before start, clips carry child_id so the wait can find them, and there is a vitest.
4. Medium, mic prompt: fixed. A parent card with an Allow button before Let's play. ChildOut already has auto_assist and record_attempts (app/api/children.py:72,75). The re-prompt question goes into the spike and the owner device checks.
5. Medium, overclaim: fixed in the copy, SPEC 15, COPPA and policy wording.
6. Medium, D5: fixed. Recommends never, and gives the alternative's cost.
7. Medium, consent reference: fixed. TASK-22 AC #8 is the consent record (moved from TASK-36 #5), and the plan adds a SPEC 18 release-gate bullet and a COPPA checklist line.
8. Low, pending_clip: fixed. Cleared on failure, no wait without a live recorder, tested.
9. Low, attach: fixed. AttemptQueue.setRecording updates memory and calls save(). The queue does keep items in memory and persist them (attemptQueue.ts), and drain() goes through flush() (line 387), so "upload step in flush" reaches outbox and recovery drains.
10. Low, mic lifecycle: fixed. Ended or muted track ends capture with the parent note, no resume, tested.
11. Low, D7/D11: fixed. D7 is split into a and b; D11 has no default and is not pre-answered.
12. Low, never-child-facing: fixed. The SPEC 15 statement is added and the test checks a bare boolean; the mic keys are listed under SPEC 18.

New, from the revision (all Low, none blocks the owner's read):
A. Low (existing tests break under the new gate). tests/api/test_attempt_recordings.py, test_data_rights.py and test_audit_and_recording_switch.py upload to POST /sessions/{id}/recordings with the default none provider and auto_assist off (test_retention.py only partly sets up the fake assessor). Each will start getting 422 recording_disabled. Fix: build step 2 names a shared fixture that opts the child in and runs the fake assessor (with AUTO_ASSIST_FAKE_OK if D12 = refuse), so those tests keep testing what they test today.
B. Low (readiness source left open). The start-screen card needs assessor.ready before the first session on a device. "From the last SessionStart" has no value on a fresh device and goes stale when the provider changes. Fix: decide now on one neutral boolean on the child read (the same three-way condition as capture_tries, a bare boolean, covered by the key scan), and drop the last-SessionStart option.
C. Low (mic held open on the start screen). If Allow keeps the stream until Let's play, the mic stays open, with the browser indicator showing, for as long as the start screen is up. Fix: stop the tracks once permission is granted, and acquire again in the start tap (no prompt once granted); add a vitest that no track is live on the start screen after Allow.
D. Low (D11 context). TASK-22's notes record that the 2025 COPPA Rule bars indefinite retention while the default is keep. D11 should say so, so the owner weighs (a) hint against (b) automatic 90 days knowing this, even though it only matters at go-public.

Verdict: PASS. The plan is ready for the owner. A to D can be folded in at build time (A and C in steps 2 and 5, B in step 2, D as one sentence in D11) and do not need another review round.
---
<!-- COMMENTS:END -->
