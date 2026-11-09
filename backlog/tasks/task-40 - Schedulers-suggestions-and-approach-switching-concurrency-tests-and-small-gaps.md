---
id: TASK-40
title: >-
  Schedulers, suggestions and approach switching: concurrency, tests and small
  gaps
status: To Do
assignee: []
created_date: '2026-11-09 02:26'
updated_date: '2026-11-09 02:26'
labels:
  - follow-up
dependencies: []
priority: low
ordinal: 48000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Low findings left after the TASK-12 (db354ea), TASK-13 (71b9938) and TASK-14 (9d84e35) reviews, all PASS and not fixed in later commits. TASK-12:
1. app/progress.py:107, SPEC 11 History and SPEC 10: the history cutoff compares Attempt.created_at (client clock) with LevelChange.at (server clock); the codebase avoids this elsewhere (app/api/sessions.py:208). A device clock behind or ahead makes "needs N more" stick or pre-change attempts leak in. Cut on server-side facts instead (attempts in sessions started after the change, or an Attempt.id bound).
2. app/api/sessions.py:140-156 (close_session), SPEC 10 (a session is evaluated once): the ended_at check and the evaluation share a deferred transaction with no conditional update; two concurrent closes can both pass. Claim the close with UPDATE ... WHERE ended_at IS NULL and evaluate only when rowcount is 1.
3. app/engine/schedulers/time_based.py:110-120, SPEC 11 (1.34): when the turn target leaves and a new target joins in the same gap, the successor is taken from the old order only, so the newcomer is skipped for the cycle. Look up the successor in the merged order.
4. app/engine/schedulers/time_based.py:193 with app/api/targets.py PATCH, SPEC 11 (first turn probe is a baseline): turns_done survives an archive and reactivate or a manual level move while the history resets, so the first turn back can raise "looks resolved" without a fresh baseline. Reset turns_done when the history resets, or record it as intended in SPEC 11.
TASK-13:
5. web/src/parent/suggestions.tsx:118-131, SPEC 11 approve 409s: after 409 suggestion_stale or suggestion_resolved the card keeps its Approve and Dismiss buttons, and onResolved is not called. Treat the suggestion as resolved on those codes.
6. web/src/kid/KidMode.tsx:487, SPEC 10 parent gate list: onResolved builds the new summary from the render-time summary, so approving two suggestions quickly overwrites the first update. Use a functional setSummary.
7. app/api/suggestions.py:292-352, SPEC 11 approve: two concurrent approvals both pass _require_open; use a conditional UPDATE ... WHERE status=open and answer 409 on rowcount 0.
8. app/models/types.py LevelChangeReason comment says scheduler also covers a Cycles rotation, but a rotation logs no LevelChange (stale comment).
9. Approval of the Cycles "looks resolved" suggestion has no end to end API test of its own (shares the to_status mastered branch).
TASK-14:
10. app/api/children.py:344-355 (change_approach), SPEC 7: the confirming POST recomputes the unsupported set and moves and is not bound to what the preview showed; a goal approved or a model recorded in another tab between preview and confirm can archive a target the parent never saw. Send the previewed ids or count and answer 409 approach_change_confirm again when the set differs, or add a test pinning that POST uses current data.
11. tests/api/test_approach_change.py:57-89: no test covers a kept mastered target that is moved to a runnable level. Add one, or skip non-active targets in _level_moves and say so in SPEC 7.
Notes: ConfusionSection analysis does not reload the lifted suggestions list, so a new mention_to_slp shows only after reload; TASK-11 builder: an older release validates ChildSettings with extra=forbid, so a manual rollback would fail on rewritten rows (consider ignoring unknown keys in ChildSettings).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Scheduler history cutoff uses server-side facts only; tests for a device clock behind and ahead
- [ ] #2 close_session claims the close atomically; a test closes the same session twice and sees one evaluation, one suggestion and one sessions_in_turn increment
- [ ] #3 Cycles successor lookup uses the merged order; engine test for leave-and-join in one gap
- [ ] #4 turns_done resets with the history (or SPEC 11 says it is intended); test for archive then reactivate
- [ ] #5 Suggestion cards hide Approve and Dismiss after 409 suggestion_stale or suggestion_resolved and call onResolved; vitest for both codes
- [ ] #6 KidMode onResolved uses a functional state update; vitest approves two suggestions in flight
- [ ] #7 Concurrent approvals of one suggestion give exactly one LevelChange and a 409 for the other; API test
- [ ] #8 The LevelChangeReason comment is corrected
- [ ] #9 An API test approves a Cycles resolved suggestion end to end
- [ ] #10 The approach change POST is bound to the previewed set (409 approach_change_confirm when it differs) or a test documents current-data behaviour
- [ ] #11 A test covers a kept mastered target moved by an approach change, or SPEC 7 and _level_moves are changed to skip it
- [ ] #12 Running a confusion analysis reloads the child page suggestions list
- [ ] #13 ChildSettings ignores unknown stored keys, so a manual rollback does not fail validation on rewritten rows (test)
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Originating tasks: TASK-12 review Lows 1, 3, 4, 5 (Low 2 was fixed in TASK-13); TASK-13 review Lows 2 to 4 (Low 1 fixed by TASK-14) and Notes; TASK-14 review Lows 1 and 2 and Notes; TASK-11 builder Outside the ticket.
<!-- SECTION:NOTES:END -->
