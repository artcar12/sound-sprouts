---
id: TASK-12
title: Accuracy-based and time-based schedulers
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
ordinal: 12000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Progression schedulers per SPEC.md section 11: registry, accuracy-based (traditional, minimal pairs) windowed by attempts per target, time-based Cycles with child-level rotation state and probes, manual override, and level offers limited to levels an activity in the approach supports (section 9).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Accuracy scheduler suggests level up at threshold over window_attempts scored attempts per target at the current level (close weighted by close_weight), step back below step_back_threshold, and shows needs N more tries until the window fills
- [x] #2 Time-based scheduler rotates targets every rotate_every_sessions sessions using Child.scheduler_state and suggests looks resolved when the probe reaches resolved_threshold at the start of a new cycle
- [x] #3 Scheduler decision tests (SPEC.md section 20) pass
- [x] #4 The three approaches all run end to end (Stage 2 done when)
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. app/engine/schedulers: Scheduler ABC + @register_scheduler registry (id, Config, plan_session, evaluate, progress), ChildPracticeState / PlanResult / Evaluation shapes (engine stays DB-free; runnable levels precomputed per target by the caller).
2. Accuracy scheduler (traditional, minimal_pairs): plan = Stage 1 planner over all active targets; evaluate per target practised in the ended session: window of the newest window_attempts scored attempts at the current level (since its last LevelChange), level_up at threshold to the next runnable level (mastered when none above), step_back below step_back_threshold only to the level just below when it can run; needs N more until the window fills.
3. Time-based Cycles scheduler: Child.scheduler_state {cycle, order, turn, sessions_in_turn, turn_number, turn_after_session_id}; plan practises only the turn target (rotation passes targets that can't run); evaluate counts a session with scored practice on the turn target, rotates after rotate_every_sessions, new cycle after the last; probe = first probe_attempts scored say-it attempts on the target this turn; looks resolved from the target's second turn (a new cycle) on, once per turn.
4. Planner placement logic kept as the shared helper both schedulers call (plan_session over a target list).
5. Config models move into the scheduler modules; reference loader validates approach configs through the registry.
6. app/progress.py glue: state from DB, plan at session start (persist scheduler_state), evaluate in close_session (both end paths), store Suggestion rows with session_id in detail, dedupe open identical suggestions; summary returns the session's suggestions.
7. TargetOut.progress (needs_more, accuracy, in_turn, cycle) for the child page target card; text keys; make types.
8. Tests first: SPEC 20 scheduler decision tests (engine) + API tests (start/end/auto-close, idempotence, dedupe, progress field) + component test for the card.
9. SPEC 1.34 (11, 6, 10, 20) and changelog; make test; commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions (SPEC 1.34):
- Interface: plan_session returns PlanResult (plan + new Child.scheduler_state), evaluate returns Evaluation (suggestions, child state, per-target states), plus progress() for the target card. Engine stays DB-free; app/progress.py maps rows and writes results. Configs moved from app/reference/scheduler_configs.py into the scheduler modules; the loader validates through the registry (lazy import, the engine imports app.reference).
- Placement stays in app/engine/planner.py (now documented as the shared helper); accuracy passes all active targets, Cycles passes only the turn target. Planner tests unchanged and green.
- History: each target's scored attempts since its last LevelChange (any reason), newest first, max 500, with session ids (RecentAttempt.session_id added). Window or probe restarts after a manual change or approach change, even back at a level held before.
- Accuracy: only targets with scored attempts in the ended session are judged; level up goes to the next runnable level (passing over an unrunnable syllable), or level_up with to_level null / to_status mastered when none is above (sentence; minimal pairs at word). Step back only to the level just below when runnable.
- Cycles: one target per turn; a session counts when it has a scored attempt on the turn target (counted at close); a target that can't run passes its turn at planning (reason kept); nothing runnable leaves the rotation as is. Probe judged once per turn when it fills, stored on the target; resolved from the target's second turn on (turns_done >= 1), never on the baseline. Added close_weight (default 0.5) to TimeBasedConfig for the probe. Cycles suggests no level moves.
- Suggestions: stored open with created_at and detail.session_id; an open one with the same kind, target, from_level, to_level, to_status is not stored again. A session summary lists the suggestions its end raised (json_extract on detail.session_id), so both end paths and repeated ends return the same summary. No migration needed (Suggestion table existed).
- Needs N more: TargetOut.progress {needs_more, window_attempts, accuracy, in_turn, cycle} on list/get/patch target routes; the child page card shows 'Needs N more tries...', then 'X% right over the last 20 tries', or 'Practising now (round N)' under Cycles.
- Manual override: reused TASK-7/30's PATCH /targets/{id} (LevelChange reason manual), unchanged.
Validation: make test green (ruff; pytest 1009 passed; tsc; vitest 23 files / 382 passed). New tests: tests/engine/test_schedulers.py (26), tests/api/test_scheduling.py (9), web/src/parent/progress.test.tsx (3); test_every_approach_plans_and_plays_end_to_end now checks each approach's evaluate.
AC #4 left unchecked: each approach plans, plays, logs, ends and evaluates end to end through its scheduler (API test), but a parent can't yet see or approve a suggestion (TASK-13), so progression isn't a closed loop; Stage 2 lists suggestions as its own item.

AC #4 (three approaches run end to end) verified by TASK-14: tests/api/test_sessions.py::test_three_approaches_run_end_to_end_with_a_switch.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Scheduler registry plus accuracy and time-based (Cycles) schedulers in app/engine/schedulers, wired through app/progress.py into session start (plan_session, Cycles state persisted) and both session end paths (evaluate, Suggestion rows, deduplicated, listed in the session summary), with target progress on the child page cards. SPEC 1.34. Verified with make test (pytest 1009, vitest 382) including the SPEC 20 scheduler decision tests.
<!-- SECTION:FINAL_SUMMARY:END -->
