---
id: TASK-7
title: 'Frontend: kid mode'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:29'
updated_date: '2026-11-06 13:47'
labels: []
milestone: m-0
dependencies:
  - TASK-6
references:
  - docs/SPEC.md
ordinal: 7000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The child-facing practice screens. Implements SPEC.md section 9.1 (minimal pairs flow), 9.2 (say it), section 10 (session flow, one-handed parent scoring, child-facing feedback rules, parent gate, rewards, batched attempts with client UUIDs) and the audio rules in section 17 (tap-to-play, iOS speechSynthesis priming). Must work in iPad Safari and on a phone.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Session start tap primes speechSynthesis; models play only on tap, using the parent recording when one exists, otherwise browser TTS
- [x] #2 say_it and minimal_pairs components follow sections 9.1 and 9.2, including the minimal pairs mismatch path (show the picture the child asked for, error type from the pair's process)
- [x] #3 Three large one-handed scoring buttons (correct, close, not yet) at the bottom edge, with an optional error-type second tap; child-facing feedback is only praise or neutral encouragement and no failure sound plays
- [x] #4 Attempts are posted in batches with client UUIDs and retried when offline; the session ends at the attempt goal or time limit
- [x] #5 Kid mode hides navigation behind the parent gate (2-second press-and-hold plus an adult question); rewards every reward_every attempts plus an end-of-session reward, themed by interests
- [x] #6 A parent can set up the child, approve targets, and run a say-it or minimal pairs session on a phone or iPad with every attempt logged (Stage 1 done when, verified against a local build)
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Tests first (web/src/kid/*.test.ts(x), activities tests): priming on start tap, tap-only playback, recording preferred over TTS, say_it per level incl. carriers, minimal pairs normal + mismatch, score bar + second tap, banned feedback words, queue batching/retry/duplicates/reload, end at goal and time limit, gate hold + question + back button, reward cadence, registry.
2. kid/audio.ts: speech priming (silent utterance + silent audio element unlock in the start tap), playModel (recording via /api/media, TTS fallback, carrier splice), availability.
3. kid/attemptQueue.ts: client UUIDs, sessionStorage per session id, batch by size/timer, backoff retry, online event, 422 split, duplicates = success, drain.
4. kid/gate.tsx: 2 s hold + arithmetic question; history guard entry blocks back.
5. Activities: ScoreBar + error-type second tap (timeout/skip), Feedback (praise/neutral only), SayIt and MinimalPairs (mismatch path, retry once).
6. kid/KidMode.tsx: start screen, 409 message, rounds, rewards themed by interests, end at goal/time limit, drain + end, end reward, summary behind gate.
7. CSS for phone portrait and iPad landscape; make test/types-check/build; browser run on make dev with scratch DB at 390x844 and 1180x820; verify attempts once each via API.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions the spec did not settle:
- Screen flow: /kid/:childId start screen (Hi <name>, one big Let's play) -> rounds in plan order -> end-of-session reward (trophy + the session's stickers) -> Finish -> start screen. No parent navigation in kid mode; a 'Grown-ups' corner button is the only way out.
- Audio priming: the start tap calls primeAudio() synchronously before the session POST: speechSynthesis.cancel + a silent (volume 0) utterance + getVoices, and a silent 8 kHz WAV data URI played on one shared HTMLAudioElement (unlocks it on iOS). Every later model reuses that element.
- Playback: one 'Hear it' control per item, never autoplay (not even on the mismatch retry). Recording (GET /api/media/{key}) beats TTS; a recording that fails to play falls back to TTS of the text. At phrase and sentence level the parent recording is the word only, so the carrier is spliced: TTS says the text before the word, the recording plays, TTS says the rest. TTS: en-US voice (local first), rate 0.85. No speech and no recording -> a visible status line telling the parent to say it or record it.
- ActivityProps gains env (show_text setting, error choices for the round's target, process names, timings). Registry typing unchanged.
- Show text: show_text true/optional shows the word or phrase large; false shows it only in a small parent line above the score bar ('Model: my cup').
- Scoring: Correct/Close/Not yet at the bottom edge (119x79 at 390 wide, 295x88 at 1180, bar capped at 900px on wide screens). Close and Not yet open the optional second tap in the same thumb area; Skip or 6 s timeout logs without an error type. Correct has no second tap.
- Error types: the target's own process, then every process with a substitution whose from covers the target phoneme (id, place or manner), then distortion and other ('Something else'). For a minimal pair the pair's process is added first if the target list lacks it.
- Minimal pairs: parent scores with the same three buttons. Correct = heard the intended word (heard_word_id = intended). Not yet's first second-tap option is 'Heard <other word> (<pair process>)': the mismatch path, logged not_yet + heard_word_id = other word + error = pair's process; the screen shows the other picture ('You said tea!') with 'Let's say key' for 3 s, then the same pair once more (one retry). Close, other choices, Skip or timeout log without a heard word and move on.
- Feedback: praise list for correct; 'Nice try! Let's say it again.' for close and 'Good try! Let's say it again.' for not yet; 1.4 s; no sound for any result. Tests check every message against a banned-word list (wrong, no, not, incorrect, fail, bad, oops, mistake, ...).
- Session end: attempt goal and time limit come from the plan (attempt_goal, time_limit_minutes); reward_every from the child's settings. At the time limit the item in progress is finished ('Last one!' shows) and the next logged attempt ends the session. The session also ends when every round is done. Mismatch retries count as attempts.
- Rewards: every reward_every attempts a full-screen sticker (tap or 2.5 s). Themes match interests by keyword (dinosaurs, vehicles, trains, space, ocean, animals, bugs, music, royal, sports); several matching interests pool their stickers; no match = stars. Emoji + CSS only.
- Attempt queue: one AttemptQueue per session; client_id = crypto.randomUUID() and created_at at score time; saved to sessionStorage 'ss:attempts:<session id>' (attempt fields only, never the name). Post when 5 wait or 10 s after the oldest; up to 100 per batch. Network error/5xx/408/409/429/401 -> retry with backoff 1, 2, 4 ... 30 s, plus an immediate retry on the online event. Accepted and duplicate ids leave the queue. 422 -> resend one by one, drop only attempts refused alone (counted). 403/404 -> drop (counted). drain() before POST end; offline at the end keeps retrying while kid mode is open and posts end once drained; the parent menu shows how many are waiting.
- Reload: no resume. On mount kid mode drains every stored queue in the tab and posts end for those sessions; the start screen starts a new session (the server closes stale ones anyway).
- Parent gate: HoldButton fires after 2 s of pointer (or Space/Enter) hold; letting go early cancels. Then 'What is a + b?' with a, b in 6..12; a wrong answer gives a new question. Passing opens a parent menu: End the session now / Back to the parent area (drains up to 5 s and posts end first) / Keep practising; after the end it shows the summary counts (SPEC 10 diagram: summary behind the gate).
- History: on mount a guard entry with the same URL is pushed (state kidGuard). Back pops to the kid entry below, so the router never leaves; the popstate handler re-pushes the guard (with the URL captured at mount, for the reload case) and opens the gate at the hold step. Leaving through the menu releases the guard and navigates. Not covered: closing the tab or reloading (browser beforeunload can't run the gate; iPad Guided Access is the real lock).
- 409 at start: 'Nothing to practise yet!' plus the planner's reasons under a 'Why (for grown-ups)' disclosure; leaving goes through the gate.

Validation: make test green (ruff, 729 pytest, tsc, vitest 10 files / 62 tests), make types-check clean (schema.d.ts unchanged), make build OK. Browser (in-app, make dev on API_PORT 8011 with DATABASE_URL and MEDIA_DIR in a scratch dir outside the repo, fake household parent@example.test, fake child Testy, interests dinosaurs, trucks): created the child, 409 path at start (message + reasons), back button pressed three times stays on /kid/1 with the gate at the hold step, early release does not open the question, gate passed back to parent mode. Goal from lists (/k/ word, /s/ phrase) approved. Say-it session at 390x844 and 1180x820: silent utterance (volume 0) spoken before the session POST, nothing played until the tap, TTS said 'shark', carriers 'one dinosaur', 'my sandwich', 'bye-bye, scarf', reward stickers at 2 and 4 (dinosaur theme), end at goal 6, batches of 5 + 1 then end; GET /sessions/1/attempts: 6 rows, 6 unique client ids, ended_at set; summary behind the gate. Switched to minimal pairs (fronting goal approved, fake WAV recordings for key/coat/cap/car): at 390x844 the coat recording played from /api/media on tap, Not yet offered 'Heard goat (Prevocalic voicing)' first, mismatch showed the goat picture, one retry; at 1180x820 the rest with attempts failing offline (4 waiting shown in the parent menu), the online event drained them and posted end: 6 rows, 6 unique. Reload mid-session with 2 unsent attempts: on reload they were sent once and the session closed. No horizontal overflow at either size; score buttons 119x79 (phone) and 295x88 (iPad). Server log has no child name. The pane was hidden, so layout was checked by DOM measurements, not screenshots; iOS Safari itself was not available here.
Belongs to other tickets: parent goal review still offers isolation/syllable without a recorded model (backend activity levels, SPEC 9.2; noted by the TASK-6 review); attempts stored in one tab are only sent when kid mode opens again in that tab; PWA/offline practice is Later.

Review round 1 fixes (2026-11-06, SPEC 1.13):
1 (high) finish loop / lost attempts: queues now live in kid/outbox.ts, outside React. finishSession(id) drains (drain() sleeps out the backoff and wakes early when the queue empties or closes, so it never spins) and then posts the end; it stops only on delivery or close. start() no longer closes the previous queue: the old session keeps draining and posts its own end. Tested in kidmode.test (offline end, Finish, Let's play, online event: both sessions delivered and ended, no further calls over 120 s) and re-driven in the browser against make dev (fetch wrapper failing attempts/end: 40 + 2 attempts held in localStorage, 3 retries per 10 s with no timer lag, then online: both delivered, session 2 ended).
2 (medium) Back after leaving: useHistoryGuard keeps the guard directly on a kidBase entry; leaveTo(url) steps back off the guard and replaces the base with url. Back from the parent area now goes to the page before kid mode. Tested in kidmode.test and in the browser (Back from /parent/children/1 after leaving landed on the earlier parent page, not kid mode).
3 (low) double tap: audio.ts has a play token bumped by every play and stopAudio; a superseded play returns 'stopped' without the TTS fallback. Test in audio.test.
4 (low) goal on a mismatch: ActivityProps gains onItemEnd, called when an item's feedback or mismatch picture finishes; kid mode sets endDue at the goal or time limit and ends on onItemEnd. Tested at activity and KidMode level.
5 (low) tappable pictures: per coordinator decision the three-button bar stays; each picture card is a button (intended = Correct, other = Heard <word> with the pair's process). SPEC 9.1 records the reconciliation. Caveat: a child grabbing the screen can now score by tapping a picture.
6 (low) storage: unsent attempts in localStorage (attempt fields only), with a per-tab lease (ss:attempts-owner:<id>, 5 s heartbeat, 15 s expiry) so two tabs never send the same session. HouseholdProvider calls recoverStoredAttempts() on login, which finishes every stored session no other tab holds. SPEC 10 session lifecycle updated.
7 (tests) added: online-event retry, lease, KidMode reload recovery (with a session leased by another tab skipped), finding 1 scenario, finding 2 Back, finding 4 mismatch at goal, picture taps, empty and repeated wrong gate answers, double tap; the registry test now compares with the id = "..." values in app/engine/activities/*.py. A whitespace-only gate answer is blocked by the input's pattern (browser validation), so it is not a test case.
make test (729 pytest + 71 vitest), make types-check and make build green.

Review round 2 fixes (2026-11-06, SPEC 1.14):
R1 (medium) reload left attempts unsent: TAB_ID now lives in sessionStorage (ss:tab-id), which survives a reload of the same tab, so a reloaded page treats its old lease as its own and sends at once. Queues also release their lease on pagehide (and take it back on a persisted pageshow). recoverStoredAttempts retries after LEASE_MS + 1 s when it skipped a session another tab held. A duplicated tab copies sessionStorage and so the id; both may then send the same session, which the server dedupes by client_id. Test: kidmode.test leaves this tab's lease from the previous page load (delivered at once, no session started), another tab's fresh lease (delivered after it expires) and an orphan stale lease (removed). Browser: rejected attempt posts, 2 scored in session 4, reload of /kid/1: delivered 0.3 s after load (2 rows, 2 unique), session 4 ended, no session 5.
R2 (medium) child could score by tapping pictures: picture buttons removed per coordinator decision; the mismatch is Not yet then Heard <word>. SPEC 9.1 reconciliation rewritten, 1.14 changelog line supersedes 1.13's tappable pictures. Test asserts pictures are not buttons and tapping them logs nothing.
R3 (low) orphan lease keys: released on pagehide; recoverStoredAttempts removes lease keys that are stale (or this tab's with no open queue). Browser: the reviewer's orphan keys for sessions 3 and 5 were gone after login.
make test (729 pytest + 72 vitest), make types-check and make build green.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Kid mode (SPEC 9.1, 9.2, 10, 17): say_it and minimal_pairs activities behind a typed registry, iOS-safe audio priming with recording-over-TTS models, one-handed scoring with an error-type second tap, praise-only feedback, interest-themed rewards, the parent gate with a history guard, and an outbox that keeps unsent attempts in localStorage and delivers them across sessions, reloads and tabs. Review round 1 fixed the finish loop, Back after leaving, double-tap audio, ending on a mismatch, tappable pair pictures and storage. Verified with make test, types-check, build and browser runs against make dev.
<!-- SECTION:FINAL_SUMMARY:END -->
