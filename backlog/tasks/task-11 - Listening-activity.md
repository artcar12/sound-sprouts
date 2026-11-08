---
id: TASK-11
title: Listening activity
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:29'
updated_date: '2026-11-08 03:01'
labels: []
milestone: m-1
dependencies: []
references:
  - docs/SPEC.md
ordinal: 11000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Auditory bombardment (SPEC.md section 9.3): played target words with pictures, no production or scoring; needed by the minimal_pairs and cycles session templates.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Listening logs one attempt per word with result null, and exposures count toward neither the attempt goal, reward_every nor accuracy; the plan gives listening its own item count
- [x] #2 The three approaches all run end to end (Stage 2 done when)
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Tests first: builder (tests/engine/test_activities.py), planner placement and item counts (test_planner.py), attempt rules and summary exposures (tests/api/test_sessions.py), accuracy ignores null (new tests/engine/test_scoring.py), Listening component and kid-mode counting (web).
2. Backend: ListeningBuilder (app/engine/activities/listening.py, unscored, all levels, words with pictures, parent recordings) in the Round union; NOT_YET_IMPLEMENTED emptied; supported/runnable levels count scored activities only.
3. Item count: new child setting listening_items (age bands 6/8/10, default 8 for stored settings without it), editable on the child form.
4. Planner: listening entries get listening_items split over the slot's targets (at least 1 each); the attempt goal splits over scored entries only; listening kept for a target only when a scored activity for it is planned; exposures are not recent use for word rotation.
5. Attempts: null result only for unscored (listening) rounds (already enforced); session summary attempt_count excludes exposures, new exposure_count; app/engine/scoring.py weighted accuracy ignores null results for TASK-12.
6. Frontend: Listening component (one tap starts, plays each word with its picture, auto-advances), registry, KidMode excludes exposures from count, goal and stickers and still plays trailing listening rounds once the goal is reached; text keys; end-menu summary shows exposures.
7. SPEC 1.32 (5.6, 6, 9, 9.3, 10, 17), make types, make test, commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions (SPEC 1.32):
1. Item count lives in a new child setting listening_items, copied from the age bands (6 under 4, 8 at 4 to 5, 10 at 5 and up) and editable on the child form (field and settings list are term keys). Pydantic default 8 for settings stored before it, so no data migration. Rollback note: an older release validates child settings with extra=forbid, so a child whose settings were rewritten by this release would fail validation if production were rolled back by hand.
2. Each listening slot plays listening_items words shared evenly by its targets (at least one each); the attempt goal is split over scored entries only; plan entries stay target by target, so cycles gives each target listening, say it, listening.
3. A target gets listening only when one of its scored entries is planned, so a session is never only listening (no new skip code; the scored entry's skip explains).
4. Listening is unscored and declares all five levels (plays the target's words whatever its level, no recorded model needed), but supported_levels and runnable_levels in app/children.py now count scored activities only, so listening never makes a level runnable (minimal_pairs stays word only).
5. A bombardment list names each word once (capped at the number of picturable target words). Exposures are not recent use for word rotation (build_rounds filters null results), so the words heard are still the words practised next.
6. Component: one tap on Listen starts the list (SPEC 17 says audio plays on a tap), then each word plays and advances by itself after a 1.2 s pause (2 s if speech can't play, and the parent is told). Exposures log once the word has played, with result and scorer null, through the normal attempt queue.
7. Kid mode: exposures never count toward the goal, progress bar or stickers. When the goal or time limit is reached in a scored round followed by listening, those listening rounds still play (cycles' closing bombardment) before the end; any other listening round stops after the word playing at the time limit.
8. Session summary: attempt_count now excludes exposures; new exposure_count. The only parent-facing count is kid mode's end menu, which adds 'Heard N words in listening.' There is no session history screen yet (TASK-17 progress views).
9. No scheduler exists yet (TASK-12), so accuracy that ignores null results is a new app/engine/scoring.py (scored_attempts, window, weighted_accuracy) with tests, for TASK-12 to use.
10. Clinical name of the listening activity is now Auditory bombardment; plain stays Listening.
11. NOT_YET_IMPLEMENTED is kept as an empty set (the mechanism and the activity_not_built code stay for a future activity).

AC #2 left unchecked: every approach's session template now plans and plays end to end (tests/api/test_sessions.py::test_every_approach_plans_and_plays_end_to_end), but cycles still runs every active target each session through the Stage 1 planner rather than rotating (time_based scheduler), and no approach progresses yet; both are TASK-12 (with suggestions TASK-13 and approach switching TASK-14). Stage 2 done-when needs those.

Validation: make test green, ruff clean, pytest 971 passed (948 before), tsc clean, vitest 22 files / 376 tests (369 before).

Fix round 1 (SPEC 1.33):
1. Closing bombardment (finding 1, KidMode.tsx): kid mode now remembers the target of the scored round the goal or time limit was reached in and plays only the listening rounds for that same target straight after it; the next target's opening listening round ends the session instead of waiting on a Listen tap. kidmode.test.tsx cycles() fixture now uses the real planner order (L t1, S t1, L t1, L t2, S t2, L t2), plus new tests: time limit in cycles plays t1's closing list in full then ends; minimal_pairs order (L t1, MP t1, L t2, MP t2) ends after MP t1 at the time limit and at the goal. All four fail on the old code. SPEC 10 Rewards text says same target.
2. recent_attempts (finding 2): filters result IS NOT NULL in the query before the RECENT_ATTEMPTS limit; test with 50 scored rows followed by 20 newer exposures. build_rounds' own null filter kept as a guard.
3. listening_items for old rows (finding 3): read-path re-apply, no migration. refresh_age_defaults now also re-applies the current band to an age_default child whose stored settings lack listening_items (same band, so no move notice; stored, so later reads agree). Custom children keep the pydantic fallback 8. SPEC 5.6 amended to say both. Test covers under-4 (6), 5-and-up (10), list and get, and a custom row (8).
4. Remainder (finding 4, planner.py): each slot's words are split with divmod, remainder one each to the first targets (8 over 3 is 3, 3, 2), at least one each; SPEC 9.3 says so. New planner test with three cycles targets.
Validation: make test green, pytest 974 passed, tsc clean, vitest 22 files / 379 tests. No API shape change, so no make types.

AC #2 (three approaches run end to end) verified by TASK-14: tests/api/test_sessions.py::test_three_approaches_run_end_to_end_with_a_switch.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Listening (auditory bombardment) landed: ListeningBuilder in the Round union, planner placement with its own item count (new listening_items child setting), exposures logged with result null and kept out of the attempt goal, stickers, summaries and accuracy (app/engine/scoring.py), and the kid-mode Listening component registered under the same id. Verified by make test (pytest 971, vitest 376) including builder, planner, attempt-rule, scoring and component tests and an end-to-end test of all three approach templates. AC #2 left open for TASK-12 (cycles rotation and progression).
<!-- SECTION:FINAL_SUMMARY:END -->
