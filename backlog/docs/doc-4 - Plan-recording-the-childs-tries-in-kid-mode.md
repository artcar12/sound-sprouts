---
id: doc-4
title: 'Plan: recording the child''s tries in kid mode'
type: other
created_date: '2026-11-17 00:36'
updated_date: '2026-11-17 00:38'
---
Status: **plan only, waiting for the owner's approval.** No capture code exists. Nothing here is
built until the owner has made the privacy call below and TASK-19 (the Azure provider) is
decided. SPEC 15 links here; when this is approved and built, its decisions move into SPEC 15,
18 and 19.1 and this file is marked as done.

## Why

Auto-assist (SPEC 15, TASK-20) suggests a score from a recording of the child's try. The
server half is built: `POST /api/sessions/{session_id}/recordings` stores an `attempt_recording`
for the session's child and answers a `recording_key`, and an attempt names it as
`recording_key`. Kid mode records nothing today, so no suggestion is ever made in the real app.
This plan covers the missing client half.

## The privacy call (the owner decides)

Recording a 4-year-old's voice on every try is new personal information under COPPA
(Backlog doc-3, SPEC 18). The app already stores the child's voice when a parent records a
confusion log entry or an intelligibility check, but those are single, deliberate recordings.
This would be one recording per try, made while the child plays.

Proposed rule: **recording happens only for a child whose parent turned on both
`Child.auto_assist` and `Child.record_attempts`, and only while a provider is ready.** Either
switch off, or `AUTO_ASSIST_PROVIDER=none`, means the microphone is never opened.

What the parent is told, before anything is recorded:

- **Child form.** The auto-assist checkbox hint changes from "suggests a score" to say that
  turning it on records each of the child's tries during practice, that the recordings are sent
  to the scoring provider named in the privacy policy, and how long they are kept (the household
  retention window, SPEC 17). The Record tries hint already says recordings are made of tries;
  it gains "only while the scoring helper is on".
- **First session after opting in.** Starting a session (parent mode, before kid mode) asks for
  the microphone. The browser's own prompt follows a one-screen explanation in parent mode:
  what is recorded (each try, a few seconds), what is not (below), where it goes, the retention
  window, and that Record tries turns it off. A denied permission means practice goes on
  without recordings; the child never sees a prompt.
- **Privacy page and policy.** "On this device" lists the new store; the policy's speech
  provider placeholder is filled by TASK-19; the COPPA statement covers per-try recordings.
- **Consent.** If the owner decides COPPA needs verifiable parental consent for this (TASK-36
  AC #5 is still waiting on the consent method), turning auto-assist on goes through that step.

## What is never recorded

- Anything while auto-assist or Record tries is off, or no provider is ready.
- Listening (auditory bombardment) items and any other unscored exposure.
- The model: TTS and the parent's word recordings. Recording stops (or never starts) while a
  model plays, so a parent's voice is never captured into an `attempt_recording`.
- Anything outside an item's turn: between items, the reward screen, the gated parent menu,
  parent mode, the rater page.
- Continuous audio. Each item gets its own short clip; the microphone track is stopped when
  the session ends, the tab is hidden for good (`pagehide`) or kid mode closes.

## How it works

### Deciding to record

The session start response gains one neutral boolean, `capture_tries`, worked out on the
server: `child.auto_assist and child.record_attempts and assessor.ready`. Kid mode reads only
that flag. The name keeps the "never child-facing" key scan (SPEC 15: no key containing `auto`
or `assess` in session payloads) true, and kid mode never learns why it records.

### MediaRecorder per item

- At session start, when `capture_tries` is true, kid mode calls `getUserMedia({audio: true})`
  once (the start tap is the user gesture iOS needs) and keeps the stream for the session.
- Per production item (Say it; Minimal pairs only at levels where the child says the word, see
  open questions), a new `MediaRecorder` on that stream starts when the child's turn begins
  (after any model has finished playing) and stops on the parent's score tap, or at a cap of
  8 seconds, whichever comes first. Mime type: whatever `MediaRecorder.isTypeSupported` picks
  first of `audio/webm;codecs=opus` and `audio/mp4` (SPEC 17); the server sniffs it again.
- A score tap with no clip (permission denied, recorder error, clip under 300 ms) logs the try
  without a recording. Recording failures never block or delay scoring and are never shown to
  the child.

### Offline-safe blob queue

- localStorage cannot hold audio, so clips go to IndexedDB, store `ss-tries` (new, one
  database `ss-capture`), keyed by the attempt's `client_id`: `{client_id, session_id, blob,
  type, created_at}`. No name, no word text.
- The attempt is written to the attempt queue (localStorage, synchronously in the tap, as
  today) with a `recording: "pending"` marker instead of a key. The blob write is async and may
  finish after the tap; the sender waits for it (bounded, 2 seconds) before treating the clip as
  missing.
- **Size cap:** at most 20 MB of clips on the device (about 400 tries at 8 s of Opus). Past the
  cap the oldest clip's audio is dropped and its attempt goes without a recording; the attempt
  itself is never dropped. Clips unsent after 7 days are dropped the same way.
- `forgetSessions` (household delete, SPEC 18), sign-out and the refused-tries Discard clear
  the matching clips. Open question below on sign-out.

### Upload before the attempt is posted

The session's attempt queue (`web/src/kid/attemptQueue.ts`) gains one step before each batch
post: for each attempt in the batch still marked pending, upload its clip to
`POST /api/sessions/{session_id}/recordings`, write the answered `recording_key` into the queued
attempt (localStorage) and then delete the clip. Then the batch is posted as today. So the
server never sees an attempt naming a key it does not have, and a reload between the upload and
the post resends the attempt with the key it already has (the upload is not repeated).

Upload answers:

| Answer | What happens |
|---|---|
| 201 | key stored on the attempt, clip deleted |
| network error, 5xx, 408, 429 | retried with the queue's backoff, at most 3 times per clip; then the clip is dropped and the attempt goes without a recording, so tries are never held back by audio |
| 401 | the queue pauses as today; the clip waits |
| 409 `session_ended` | the session has ended (TASK-39 AC #3): clip dropped, attempt sent without a recording. The queue's generic 409 rule (retry) must not apply here, so the uploader checks the code |
| 422 `recording_disabled` | the parent turned Record tries off meanwhile: clip dropped, attempt sent without a recording, and the rest of the session stops recording |
| 413 `file_too_large`, 415 `expected_audio` | clip dropped, attempt sent without a recording |
| 403, 404 | as the queue does today: the whole queue, clips included, moves to refused tries |

When the batch itself answers 422 `invalid_attempt_recording` (TASK-39 AC #1: a key that is
not this child's own `attempt_recording`), the queue resends the batch with the recording keys
removed instead of moving the tries to the refused store; the uploaded file stays with
`MediaFile.child_id` set and goes with retention or the child.

### Session end and closed sessions

The queue posts the session's end only once it is empty (SPEC 10), so its own uploads always
come before its own end. A session can still close early: the next session's start closes it,
or another device ends it. Tries recorded offline in a session closed that way reach the server
as attempts without recordings, because uploads to an ended session answer 409 `session_ended`.
That loses a few clips in a rare case and keeps orphan uploads out (see open question 7).

### Retention

Clips are `attempt_recording` media, so the household window (SPEC 17, TASK-22) deletes them
and clears `Attempt.recording_key`, keeping the attempt, the parent's score and any stored
suggestion. TASK-39 AC #4 has a test for exactly this path (upload route, attachment, fake
assessor, job). A clip's age counts from its upload, not the try, so a clip that waited
offline is kept that much longer; at most 7 days with the device rule above.

## Tests to write when it is built

Server (pytest):

- `capture_tries` in the session start answer for every combination of `auto_assist`,
  `record_attempts` and provider ready; true only when all three hold; the key scan still finds
  no `auto` or `assess` key.
- An end-to-end run with the fake assessor: upload, batch, suggestion stored, retention clears
  the clip.

Client (vitest, with a fake `getUserMedia`, `MediaRecorder` and an in-memory IndexedDB, for
example `fake-indexeddb` as a dev dependency):

- `capture_tries` false: `getUserMedia` is never called, no clip store is opened.
- True: one clip per production item, none for Listening, none while a model plays; the clip
  stops on the score tap and at 8 seconds; the stream's tracks stop at the session end and on
  `pagehide`.
- Permission denied or a recorder error: tries are logged without keys, nothing shown in kid
  mode.
- Upload then post: the batch carries the key, the clip is deleted; a reload between the two
  sends the stored key without a second upload.
- Each upload answer in the table above, including 409 `session_ended` not being retried.
- A batch 422 `invalid_attempt_recording` is resent without keys and nothing lands in refused.
- Size cap and the 7-day rule drop the oldest audio, never the attempt.
- `forgetSessions`, Discard and (if decided) sign-out remove the clips.
- The kid-mode source scan (TASK-20) still finds no auto-assist identifiers.

Owner checks on a real device: the microphone prompt and indicator on iPhone and iPad Safari
and Android Chrome, clip quality from a phone held by a parent, offline practice with
airplane mode and the upload afterwards.

## Open questions for the owner

1. Do you want per-try recording at all, given COPPA treats the child's voice as personal
   information, and if so which consent step (ties to TASK-36 AC #5)?
2. Record only while a provider is ready (proposed), or also with no provider so you can play
   tries back yourself?
3. Should the parent be able to listen to a try recording from the session's attempt list?
4. Minimal pairs: record only when the child says the word, or never (the activity is mostly
   pointing at the right picture)?
5. Clip cap of 8 seconds per try, and 20 MB / 7 days of unsent clips on the device: right
   numbers?
6. On sign-out, keep unsent clips with the attempt queue (sent after the next sign-in) or
   delete them at once (safer on a shared device)?
7. Uploads to an ended session are refused (TASK-39 AC #3). Keep that, or allow a short grace
   period (for example 24 hours after the end) so offline clips of a session closed by the next
   start still arrive?
8. Should kid mode show a small recording mark during a try? The browser shows its own
   microphone indicator either way.
9. Turning on auto-assist: should it suggest a retention window (for example 90 days) when the
   household keeps recordings forever?
10. Order: build this only after TASK-19 decides the provider (as the ticket says), or earlier
    behind the fake provider for testing?
