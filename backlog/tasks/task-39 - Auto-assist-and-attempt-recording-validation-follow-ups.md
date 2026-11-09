---
id: TASK-39
title: Auto-assist and attempt recording validation follow-ups
status: To Do
assignee: []
created_date: '2026-11-09 02:26'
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
- [ ] #1 recording_key on an attempt is accepted only for kind attempt_recording of the same household and child (422 otherwise), with a test that a parent word_recording named by an attempt is refused and is not removed by delete_child
- [ ] #2 Kid mode try capture has a written plan agreed by the owner (privacy call, opt-in only, offline queue, upload before attempt, retention) before any code; after the plan is approved it is built and tested for opted-in children only
- [ ] #3 Uploads to an ended session are refused with a Problem code (tested)
- [ ] #4 The TASK-22 retention job is shown by test to clear attempt_recording files and keys captured by kid mode
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Originating task: TASK-20 review round 1 finding 4 note (pre-existing recording_key kinds), Notes for TASK-19/21/22, builder Outside the ticket (kid mode does not record tries). TASK-19 and TASK-27 stay the owner provider decisions.
<!-- SECTION:NOTES:END -->
