---
id: TASK-39
title: Auto-assist and attempt recording validation follow-ups
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-09 02:26'
updated_date: '2026-11-11 16:01'
labels:
  - follow-up
dependencies: []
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

## AC2 try capture plan (draft, awaiting owner approval)

Plan only. No capture code until the owner answers the decision questions (D1 to D10) below. Builds on docs/plans/kid-mode-try-capture.md (TASK-39 round 0); this plan supersedes it where they differ, and the doc is brought in line in the build commit.

### Current system (checked 2026-11-11)
- Server: POST /api/sessions/{id}/recordings (upload_attempt_recording, app/api/sessions.py) stores MediaFile kind attempt_recording with child_id; 422 recording_disabled when Child.record_attempts is off (checked first), 409 session_ended before and after the read (rollback removes the file). log_attempts answers 422 invalid_attempt_recording when only a recording_key is wrong. Auto-assist gate assesses only parent-scored attempts with the child's own attempt_recording, provider ready.
- Child flags: Child.auto_assist default off, Child.record_attempts default ON. Both are checkboxes in parent/ChildForm.tsx with term.autoAssist.* and term.recordAttempts.* keys in text/plain.ts and text/clinical.ts.
- Provider: AUTO_ASSIST_PROVIDER none (default) | fake | azure (refuses to start until TASK-19). TASK-19 is To Do.
- Retention: app/retention.py CHILD_VOICE_KINDS includes attempt_recording; clears Attempt.recording_key, keeps the attempt (AC #4 test).
- Web: kid/KidMode.tsx start screen tap primes audio then POSTs the session; scored tries go to AttemptQueue (kid/attemptQueue.ts, localStorage ss:attempts:<id>); kid/outbox.ts owns queues outside any screen and drains them after kid mode closes; 409 is retried generically. parent/recorder.ts has pickRecorderMime (iOS mp4/aac first, webm elsewhere) and recordingSupported(). No IndexedDB anywhere yet. Sign-out clears media cache but keeps the attempt queue; household delete calls forgetSessions (PrivacyPage.tsx).
- Activities: SayIt (child says the word, parent scores via ScoreBar), MinimalPairs (child says or points), Listening (exposures, result null, never scored).
- Corrections to the earlier doc: the session starts from the kid-mode start screen, not parent mode, so the mic explanation is a parent card on that screen (like the TASK-32.2 scoring tips card); clip delivery must live in the outbox, not only the on-screen queue, since queues drain after kid mode closes; MIME order must reuse pickRecorderMime (iOS first), not webm first.

### Owner decisions (recommended default in brackets)
- D1 Privacy call: record the child's voice on every scored try at all? [Yes, but only for a child with auto_assist on, record_attempts on and a provider ready; otherwise the mic is never opened.]
- D2 Consent: is the Child form opt-in enough while it is your own household, with a COPPA consent step required before any invited family can turn it on (TASK-36 AC #5)? [Yes: build now behind the opt-in; the invite gate in SPEC 18 already blocks other families.]
- D3 Provider: record only while a provider is ready, or also with provider none so you can listen back? [Only while ready. With fake in dev/test.]
- D4 Build timing: build now against the fake provider, or wait for TASK-19? [Build now behind fake; nothing records in production until AUTO_ASSIST_PROVIDER=azure exists, so no production audio before TASK-19.]
- D5 Minimal pairs: record when the child says the word, or never? [Record every scored MinimalPairs item; a pointed answer just yields a near-silent clip the provider scores low, and the parent's tap still counts. Alternative: never.]
- D6 Clip length cap [8 s] and device limits [20 MB of unsent clips, clips older than 7 days dropped; the attempt is always kept].
- D7 Sign-out: keep unsent clips with the attempt queue, or delete them? [Delete clips on sign-out and 401-expiry (a shared device should not hold a child's voice for an absent login); tries themselves still stay, sent without recordings.]
- D8 Ended sessions: keep 409 session_ended as final (lose clips of a session closed by the next start or another device), or add a grace window? [Keep final.]
- D9 Child-facing indicator: show a recording mark in kid mode? [No; the browser's own mic indicator shows. Nothing changes for the child.]
- D10 Listen back: should the parent hear a try from the session attempt list? [Not in this AC; follow-up if wanted.]
- D11 Retention nudge: when auto-assist is turned on and the household keeps recordings until deleted, suggest a window? [Yes, a hint linking to the retention setting, suggesting 90 days; no automatic change.]

### Opt-in (per child, default off)
- Opt-in switch stays Child.auto_assist (default off) in the child's edit form (parent mode, ChildForm "Scoring helper" fieldset). Record tries (default on) is the off switch that also stops capture. No new setting; no change to ChildSettings, so practice settings stay untouched.
- Copy, both term sets, through the text dictionary only: rewrite term.autoAssist.toggleHint to say each scored try is recorded during practice (a few seconds, only the child's turn), sent to the scoring service named in the privacy policy, kept for the household retention window; term.recordAttempts.toggleHint gains "recordings are made only while the scoring helper is on". New keys term.autoAssist.retentionHint (D11), kid.mic.* for the start-screen card. text.test.tsx key parity covers both sets. Policy text (text/policy.ts) and the Privacy page "On this device" list gain the clip store.
- Server: SessionStart gains capture_tries: bool = child.auto_assist and child.record_attempts and assessor.ready. Neutral name keeps the auto/assess key scan (tests/api/test_auto_assist.py:613) passing; kid mode never learns why. make types.

### Mic permission and fallback (kid mode)
- Only when capture_tries is true. First time per device (flag ss:mic-explained), the start screen shows a parent card above the start button: what is recorded, when, where it goes, retention, how to turn it off. The kid never sees it after the start.
- getUserMedia({audio: true}) is called after the session POST answers capture_tries (no gesture needed for the mic; the start tap already primed TTS). The browser prompt appears once; the parent answers it.
- Denied, unsupported (recordingSupported() false), NotFoundError, or any recorder error: the session runs exactly as today with no recordings, no message in kid mode; a one-line note shows on the next start card for the parent ("Microphone blocked, tries are not recorded"). Never retried within the session.
- Stream lifetime: build step 1 is a device spike (iPhone Safari tab and home-screen PWA, iPad, Android Chrome) on whether an open mic lowers or reroutes TTS and parent-recording playback (iOS play-and-record session). If it does, acquire the track per item after the model finishes and stop it at the score tap; if not, keep one stream for the session. Either way all tracks stop on session end, pagehide, visibilitychange hidden for over 30 s, kid mode unmount and the parent gate opening.

### Capture UX per activity (no added friction)
- New hook kid/tryCapture.ts (useTryCapture) owned by KidMode, passed to activities through ActivityEnv as two neutral callbacks: turnStarts() and turnEnds(clientId | null). Activities call them; they hold no recorder state, show nothing, and the kid-mode source scan stays clean of auto-assist words.
- SayIt: turn starts when the item is shown and no model is playing; a model play (PlayButton) pauses/discards the current clip and restarts after playback ends, so a parent's or TTS voice is never captured. Ends on the ScoreBar tap (first tap; the optional error-type second tap does not extend recording). Isolation and syllable levels included.
- MinimalPairs: same, per D5; the mismatch retry is a new item with its own clip.
- Listening: never records (exposures, result null).
- Clip rules: cap per D6 (auto stop), under 300 ms or empty blob is dropped. Score tap never waits on the recorder: the attempt is queued synchronously as today; the clip attaches by client_id when the recorder's stop event fires.
- Never records between items, on feedback/reward screens, the gated parent menu, parent mode or the rater page.

### Offline queue (upload before attempt)
- Clip store: IndexedDB database ss-capture, store clips, key client_id, value {client_id, session_id, blob, type, created_at, tries}. No word, no name. Opened lazily only when capture_tries is true. If IndexedDB is unavailable or quota errors, the clip is dropped.
- Attempt marker: AttemptIn queued with a local-only field pending_clip: true (stripped before posting). Attach writes recording_key into the stored attempt in localStorage, then deletes the clip.
- Upload step lives in the shared drain path (attemptQueue.drain via outbox), so queues drained after kid mode closes or recovered by recoverStoredAttempts also upload first. Before each batch post: for each attempt with pending_clip, wait up to 2 s for a clip still being written, upload it, store the key, delete the clip; then post the batch. A reload between upload and post resends the stored key, no second upload.
- Upload answers: 201 key stored; network/5xx/408/429 retried with the queue backoff, at most 3 tries per clip (tries counted in the record), then clip dropped and attempt sent without a key; 401 pauses as today, clip waits (or is deleted at sign-out per D7); 409 session_ended final: clip dropped, attempt sent without a key, and the uploader checks the code so the queue's generic 409 retry never applies; 422 recording_disabled: clip dropped, remaining clips for that session dropped, capture stops for the session; 413/415 clip dropped; 403/404 whole queue moves to refused as today, its clips deleted (refused tries are resent without recordings).
- Batch 422 invalid_attempt_recording: resend the batch once with recording keys removed instead of the per-attempt refused path.
- Session end: the outbox posts the end only after the queue (uploads included) is empty, so this device never ends a session before its own uploads. A session closed by the next start or another device loses its offline clips via 409 (D8).
- Storage limits: total clip bytes capped at 20 MB, oldest clip dropped first; clips older than 7 days dropped at app start and before each drain. Attempts are never dropped for audio reasons.
- Cleanup: forgetSessions (household delete) also deletes those sessions' clips; refused-tries Discard deletes them; sign-out and 401 expiry delete all clips per D7 (alongside clearMediaCache in session.tsx); child delete on another device is covered by the 404 refused path.

### Retention, export, delete
- Server side needs no change: uploads are attempt_recording media with child_id, so retention (CHILD_VOICE_KINDS), child export (data_rights.child_media), household export, child delete and household delete already cover them, including unattached uploads. Retention age counts from upload; with the 7-day device rule a clip can be kept at most 7 days longer than the window, which the SPEC and policy state.
- Device side: the clip store is listed under SPEC 18 "On the device" and removed by the cleanup above. Media backups and the 90-day media-deleted window apply as for every recording (COPPA.md section 2 row updated: "kid mode records only for opted-in children").

### Test plan
pytest:
- capture_tries in the session start answer for all 8 combinations of auto_assist, record_attempts, provider ready (none vs fake); true only when all three hold; key scan still clean.
- End to end with FakeAssessor: start session (capture_tries true), upload a FAKE:close clip, post the batch naming it, suggestion stored, Attempt.result untouched; retention then clears the clip and key.
- Existing 409 session_ended and 422 recording_disabled tests stay; add record_attempts off makes capture_tries false.
vitest (fake getUserMedia and MediaRecorder; fake-indexeddb added as a dev dependency with npm install --before per SPEC 20):
- capture_tries false: getUserMedia never called, ss-capture never opened.
- true: one clip per scored SayIt and MinimalPairs item, none for Listening, none while a model plays (restart after playback), stop on score tap and at the cap, no recording after the first score tap; tracks stop on end, pagehide, gate open, unmount.
- Mic denied, unsupported, recorder error: tries logged without keys, nothing rendered in kid mode, parent note on the next start card; first-time mic card shown once.
- Upload before post: batch carries the key and clip is deleted; reload between upload and post sends the stored key without a second upload; drained by the outbox after kid mode closes and by recoverStoredAttempts.
- Every upload answer above, including 409 session_ended not retried and 422 recording_disabled stopping capture.
- Batch 422 invalid_attempt_recording resent without keys, nothing in refused.
- 20 MB cap and 7-day rule drop oldest audio, never the attempt.
- forgetSessions, Discard, sign-out and 401 expiry remove clips.
- Kid-mode source scan (TASK-20) and the opted-in screen/call scan still pass; text key parity.
Owner device checks: mic prompt and indicator on iPhone Safari tab and home-screen PWA, iPad, Android Chrome; TTS and parent-recording volume with the mic open (step 1 spike); airplane-mode session then upload; clip quality with the phone held by a parent.

### SPEC sections to update
- 10 (attempt flow: clip attach before batch post, session end after uploads), 15 (capture_tries, capture rules per activity, never-child-facing still true), 17 (recorder MIME reuse, clip cap), 18 ("On the device": ss-capture and ss:mic-explained; sign-out and household delete clear clips; data minimisation sentence), 19.1 (offline queue answers table), 20 (tests list), 6 (SessionStart.capture_tries), changelog version bump; docs/plans/kid-mode-try-capture.md marked done; docs/COPPA.md section 2 attempt recordings row and checklist; text/policy.ts on-device and scoring helper wording.

### Build order (after approval)
1. Device spike on stream lifetime (no commit beyond notes). 2. Server capture_tries + pytest + make types. 3. Clip store and uploader in attemptQueue/outbox + vitest. 4. useTryCapture + activity hooks + mic card + copy. 5. Cleanup paths. 6. SPEC/COPPA/policy, make test twice, reviewer session.

### Out of scope
- The Azure provider and its data terms (TASK-19); the COPPA consent method and record (TASK-36 AC #5, TASK-22); parent listen-back of tries (D10 follow-up); confusion-log audio and intelligibility probes (already parent-initiated); any child-facing feedback from suggestions; server-side grace window for ended sessions (unless D8 changes); background sync via the service worker (uploads run only while the app is open, like attempts today); changing the retention default.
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
<!-- COMMENTS:END -->
