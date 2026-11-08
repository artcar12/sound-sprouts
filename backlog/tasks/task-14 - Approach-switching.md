---
id: TASK-14
title: Approach switching
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:29'
updated_date: '2026-11-08 03:02'
labels: []
milestone: m-1
dependencies:
  - TASK-12
references:
  - docs/SPEC.md
ordinal: 14000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Changing a child's treatment approach (SPEC.md section 7).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Targets whose kind the new approach supports are kept at their level with scheduler state reset and a LevelChange reason approach_change; unsupported targets are shown to the parent and archived on confirmation
- [x] #2 The three approaches all run end to end (Stage 2 done when)
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Audit POST/GET approach change (app/api/children.py), PATCH reactivation (targets.py), goal kind checks (goals.py), suggestion closing (progress.py) against SPEC 7, 9, 11.
2. New tests/api/test_approach_change.py: one test per SPEC 7 rule (kept level and status, state reset on child and targets, LevelChange per kept target incl. moved ones, next lower else next higher, preview lists moves and unsupported, 409 approach_change_confirm with nothing changed, archived suggestions stale, mention_to_slp untouched, stale draft can't be approved, reactivation refused, cross-household 404, next session uses the new scheduler, dismissed suppression reset). Fix any gap found.
3. Child page: lift the suggestions load into ChildPage and reload it with the targets (approach change, approval); preview move wording that is true for the recording case too; component test.
4. End to end: extend test_every_approach_plans_and_plays_end_to_end with approve, switch, next session under the new approach.
5. SPEC 1.36, make types if API changed, make test, check ACs on 14 and the end-to-end ACs on 10, 11, 12, commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Audit: the approach-change routes (TASK-4), the scheduler-state reset (TASK-12) and the stale close (TASK-13) already met every SPEC 7/9/11 rule; no backend code changed. New tests/api/test_approach_change.py (9) proves each rule: kept active and mastered targets keep level and status, child and target scheduler state reset, one LevelChange(approach_change) per kept target; next higher level when nothing lower runs (isolation -> word under minimal pairs) with preview old/new; 409 approach_change_confirm with count for missing or false archive_unsupported and nothing written; archived targets' suggestions stale, mention_to_slp stays open; a draft from the old approach refused at approval (kind_not_in_approach); unknown approach 422 on preview and POST, same approach a no-op; cross-household 404 on preview and POST with nothing changed; next session plans with the new scheduler; pre-switch tries count toward nothing after it; a dismissed suggestion can be raised again after the switch.
End to end: tests/api/test_sessions.py::test_three_approaches_run_end_to_end_with_a_switch (traditional: approve level up to phrases, switch to minimal pairs moves to words, next session plans there; minimal pairs: approve learned, second goal, switch to cycles plans one turn; cycles: rotation moves on after 3 sessions, switch to minimal pairs plans both).
Child page: suggestions load lifted into ChildPage and reloaded with the targets after an approach change or approval (TASK-13 review finding 1). Preview move line reworded to 'moves from {from} to {to}, the nearest it can practise with the new approach' (the old '(the new approach doesn't practise {from})' was false for a move caused by a missing recording).
Decisions: (1) mastered kept targets also take the nearest-level move (as before), status unchanged; (2) no new API, so no make types; (3) SPEC 1.36 states the routes, the 409, status kept, state reset and history restart, the no-op and the draft re-check in section 7, and the reload in 14.
make test: run 1 and 2 failed only in children.test.tsx child-form tests (different test each time: settings source, number field clear), run 3 green: ruff clean, pytest 1042, tsc clean, vitest 393. The file passed 4/4 alone and full vitest 2/2.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Approach switching audited against SPEC 7, 9, 11: existing code met every rule; added 9 rule tests, an end-to-end test for all three approaches with approval and a switch, child-page reload of suggestions after a switch, a truthful level-move line, SPEC 1.36. make test green (pytest 1042, vitest 393).
<!-- SECTION:FINAL_SUMMARY:END -->
