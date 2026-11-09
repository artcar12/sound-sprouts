---
id: TASK-40
title: >-
  Schedulers, suggestions and approach switching: concurrency, tests and small
  gaps
status: Done
assignee:
  - '@claude'
created_date: '2026-11-09 02:26'
updated_date: '2026-11-09 19:38'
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
- [x] #1 Scheduler history cutoff uses server-side facts only; tests for a device clock behind and ahead
- [x] #2 close_session claims the close atomically; a test closes the same session twice and sees one evaluation, one suggestion and one sessions_in_turn increment
- [x] #3 Cycles successor lookup uses the merged order; engine test for leave-and-join in one gap
- [x] #4 turns_done resets with the history (or SPEC 11 says it is intended); test for archive then reactivate
- [x] #5 Suggestion cards hide Approve and Dismiss after 409 suggestion_stale or suggestion_resolved and call onResolved; vitest for both codes
- [x] #6 KidMode onResolved uses a functional state update; vitest approves two suggestions in flight
- [x] #7 Concurrent approvals of one suggestion give exactly one LevelChange and a 409 for the other; API test
- [x] #8 The LevelChangeReason comment is corrected
- [x] #9 An API test approves a Cycles resolved suggestion end to end
- [x] #10 The approach change POST is bound to the previewed set (409 approach_change_confirm when it differs) or a test documents current-data behaviour
- [x] #11 A test covers a kept mastered target moved by an approach change, or SPEC 7 and _level_moves are changed to skip it
- [x] #12 Running a confusion analysis reloads the child page suggestions list
- [x] #13 ChildSettings ignores unknown stored keys, so a manual rollback does not fail validation on rewritten rows (test)
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. AC1: attempt_history cuts on PracticeSession.started_at >= LevelChange.at (server clock), tests for device clock behind/ahead.
2. AC2: close_session claims with UPDATE ... WHERE ended_at IS NULL, evaluates only on rowcount 1; test closes one session from two DB sessions.
3. AC3: rotation() reads the successor from old order + newcomers; engine test.
4. AC4: reset Target.scheduler_state on manual LevelChange and approved suggestion; API tests (archive/reactivate, manual move).
5. AC7: approve/dismiss claim the suggestion with UPDATE ... WHERE status=open; race tests via a second request between checks and claim.
6. AC8 comment; AC9 Cycles resolved approval API test.
7. AC10: ApproachChangeIn.unsupported_ids binds the confirm (409 approach_change_confirm when the set differs); ChildPage sends it and reloads the preview on that 409; API + vitest.
8. AC11: test pins that a kept mastered target is moved.
9. AC5/AC6/AC12 frontend: suggestion cards on 409 stale/resolved, functional setSummary, analysis-then-child-page vitest.
10. AC13: ChildSettings.from_stored drops unknown keys on read.
11. SPEC 7/10/11/20 + 1.52, make types, make test.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Originating tasks: TASK-12 review Lows 1, 3, 4, 5 (Low 2 was fixed in TASK-13); TASK-13 review Lows 2 to 4 (Low 1 fixed by TASK-14) and Notes; TASK-14 review Lows 1 and 2 and Notes; TASK-11 builder Outside the ticket.

Decisions:
- AC1: the cutoff is PracticeSession.started_at >= LevelChange.at (both server clock), no migration. Attempts reaching a session started before the change (late batches, or practice in a session open across a manual change) count toward the old level. The device-clock-behind case was already covered by the attempt route clamping created_at to [session start, now]; the new test pins it. The ahead case (a late batch clamped to now) leaked before and fails on the old code.
- AC2: close_session claims with UPDATE session SET ended_at WHERE id AND ended_at IS NULL; only rowcount 1 evaluates, otherwise the object is refreshed. Test: two DB sessions both read the session open, both close it; sessions_in_turn 1, one suggestion.
- AC4: chose the reset (not 'or document'). Every LevelChange (manual PATCH, approved suggestion; approach change already did) sets Target.scheduler_state = {}. SPEC 11 says so.
- AC7: approve and dismiss claim with UPDATE suggestion SET status WHERE id AND status='open' (the stale path too); rowcount 0 rolls back and answers 409 suggestion_resolved with the status found. The race test patches _claim to run the other tab's request between this request's checks and its claim.
- AC10: chose binding. ApproachChangeIn.unsupported_ids (optional, so the previous shell's payload still works per docs/DEPLOY.md); a set that differs at all (grew or shrank) answers 409 approach_change_confirm with the current count. Only the unsupported (archived) set is bound; level moves are not, since a move never hides anything. ChildPage sends the ids and, on that 409, reloads the preview and unticks the confirm box while the error shows. OpenAPI changed: schema.d.ts regenerated (serverCodes.ts unchanged, no new code).
- AC11: chose the test (current behaviour kept): a kept mastered target moves like an active one and stays mastered; SPEC 7 says so; reactivating it lands at a runnable level.
- AC12: no code change needed. The analysis now runs on ConfusionPage (its own route), so returning to the child page remounts it and loads the suggestions list; the TASK-14 note described the older ConfusionSection. A vitest runs the analysis, navigates to the child page and sees the stored mention_to_slp loaded after the run.
- AC5: SuggestionList's onResolved gets a second 'elsewhere' flag on a 409; KidMode replaces the card, ChildPage keeps the card with its outcome and reason (no buttons) and reloads the targets. Other errors (needs_recording) keep the buttons. The old 'keeps the card' and kid 'dismiss after 409 then retry' vitests were rewritten to the new behaviour.
- AC13: ChildSettings.from_stored drops unknown keys on read (child_profile, child_out); request bodies stay extra=forbid (a 422).
Validation: make test green on the first run (ruff, pytest 1432 passed, tsc, vitest 572 passed); make types-check clean. The new API/engine tests fail on the previous code (5 of them checked in a throwaway worktree; the in-flight KidMode vitest checked against the old setSummary).

Fix round 1 (336b9c1): approach change now resets scheduler_state on archived targets too (assert added to test_unsupported_targets_need_confirmation_and_nothing_changes_until_then). Cycles counts the turn from the session's own scored attempts on the turn target via ChildPracticeState.session_scored (evaluate_session queries it), independent of the history cutoff; new test test_a_session_open_across_a_level_change_still_counts_toward_the_turn. SPEC 11 clarified, changelog 1.53. make test green (1433 pytest, 572 vitest).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
History cutoff on session start (server clock), atomic session close and suggestion answers via conditional UPDATEs, Cycles successor from the merged order, target scheduler state reset on every LevelChange, approach change bound to the previewed unsupported_ids, ChildSettings ignoring unknown stored keys, suggestion cards resolving on 409 stale/resolved with a functional KidMode update; tests for all 13 ACs (tests/api/test_scheduler_followups.py, test_approach_change.py, test_children.py, engine test_schedulers.py, vitests); SPEC 7, 10, 11, 20 and 1.52. Verified with make test (1432 pytest, 572 vitest) and make types-check.
<!-- SECTION:FINAL_SUMMARY:END -->
