---
id: TASK-13
title: Suggestions
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:29'
updated_date: '2026-11-08 02:35'
labels: []
milestone: m-1
dependencies:
  - TASK-12
references:
  - docs/SPEC.md
ordinal: 13000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Scheduler and analysis suggestions (level_up, step_back, resolved, mention_to_slp) shown to the parent with approve and dismiss (SPEC.md sections 10, 11, 14). Nothing is applied without parent approval except Cycles rotation.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Suggestions are created whenever evaluate runs: on POST /sessions/{id}/end and on the stale-session auto-close when a new session starts (SPEC.md section 10); they are shown behind the parent gate and on the dashboard, approving one applies it with a LevelChange, and dismissing records resolved_at
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. SPEC 1.35: decide and write the rules (stale status, one open suggestion per target, dismissal suppression until a LevelChange, mention_to_slp stored from analysis runs, approval re-checks) in 6, 10, 11, 12, 14.
2. Tests first: tests/api/test_suggestions.py (list, approve, dismiss, 409s, cross-household, LevelChange scheduler + window reset, manual/approach change closing, new suggestion closing older, dismissed not re-raised, both evaluate paths, mention_to_slp from an analysis run); isolation World gets a suggestion; component tests for the child page list and the kid-mode end menu.
3. Backend: SuggestionDep, app/api/suggestions.py (list/approve/dismiss), helpers in app/progress.py (close stale, store rules), PATCH target + approach change close stale suggestions, mention_to_slp stored in run_analysis, to_level always in detail (Cycles resolved), server codes suggestion_resolved and suggestion_stale.
4. Frontend: shared SuggestionList (web/src/parent/suggestions.tsx), child page section, kid end menu list, text keys in both term sets.
5. make types, make test, commit with the task file.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions (written into SPEC 1.35, sections 6, 10, 11, 12, 14):
1. New Suggestion.status 'stale' (closed by the app, resolved_at set). No migration: the column is a VARCHAR with no CHECK constraint and the longest value (dismissed, 9) is unchanged; alembic compare_metadata test still passes.
2. Any LevelChange on a target (manual PATCH that changes level or status, approach change for every kept or archived target, an approval) closes that target's other open suggestions as stale. mention_to_slp has no target and is untouched.
3. A new suggestion for a target closes that target's older open suggestions of any kind as stale, so a target has at most one open (newest judgement wins). An identical open one still blocks a copy (TASK-12 dedupe).
4. A dismissed suggestion is not raised again (same kind, from_level, to_level, to_status; for resolved also the same cycle) until the target's next LevelChange of any reason. Compared on server clocks (resolved_at > last LevelChange.at). Approved ones need no rule: approval logs a LevelChange.
5. Approve: 409 suggestion_resolved {status} when not open; target gone, not active or level != from_level -> suggestion closed as stale and 409 suggestion_stale; to_level not runnable under the current approach -> 409 with the manual-change reason (needs_recording / level_not_in_approach, or approach_gone) and it stays open (recording a model fixes it). Applies to_level, or status mastered for to_status mastered (LevelChange from_level == to_level with from_status/to_status), reason scheduler.
6. mention_to_slp: stored by POST /confusion/analysis when the run sets mention_to_slp; detail {from_level: null, to_level: null, analysis_id, code, params, text, words}. Not stored while an open one has the same text, nor when the newest resolved (approved/dismissed) one already named every inconsistent word; a new inconsistent word raises it again. Approve (button 'Got it') and dismiss only record resolution. AnalysisResult contract unchanged.
7. detail always carries from_level and to_level (store_evaluation fills nulls; Cycles resolved now sets to_level None). to_status stays present only for status moves.
8. UI: Suggestions panel near the top of the child page, only when there are open ones; kid-mode parent menu lists the session's suggestions (summary.suggestions) with the same component (web/src/parent/suggestions.tsx). Headlines are term keys term.suggestion.* in both sets; the rest common parent.suggestions.*. The card's error banner has no Dismiss button so it can't be confused with the suggestion's Dismiss.
9. SuggestionOut moved to app/api/schemas.py and gained resolved_at.
Validation: make test green (ruff clean, pytest 1032 passed, tsc clean, vitest 24 files / 391 passed); make types regenerated schema.d.ts and serverCodes.ts.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Suggestions are listed (GET /children/{id}/suggestions), approved (POST /suggestions/{id}/approve: re-checks, applies with LevelChange reason scheduler, resets the window) and dismissed (POST /suggestions/{id}/dismiss: resolved_at), household-scoped. Stale and re-raise rules decided and written into SPEC 1.35; confusion analysis stores mention_to_slp as a suggestion; detail always has to_level. Child page panel and kid-mode parent menu show them with Approve and Dismiss in both term sets. Verified by tests/api/test_suggestions.py (both evaluate paths, 409s, cross-household 404s, window reset, stale closing, dismissal rule, mention_to_slp via replay LLM), isolation sweeps, web/src/parent/suggestions.test.tsx and the kid-mode end-menu tests; make test green.
<!-- SECTION:FINAL_SUMMARY:END -->
