---
id: TASK-39
title: Auto-assist and attempt recording validation follow-ups
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-09 02:26'
updated_date: '2026-11-09 18:50'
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
