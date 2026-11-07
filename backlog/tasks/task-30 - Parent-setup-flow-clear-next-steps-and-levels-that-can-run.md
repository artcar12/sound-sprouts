---
id: TASK-30
title: 'Say-it levels that need a recorded sound model: block or explain'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-06 18:52'
updated_date: '2026-11-07 01:00'
labels:
  - frontend
  - ux
dependencies: []
ordinal: 30000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during the TASK-8 phone walkthrough on the deployed site (2026-11-06). Pick from lists lets a parent choose a say-it target at Syllable or Isolation level, but those levels need a parent-recorded model of the sound. With none recorded, Start practice shows the raw engine error "say_it can't run at level 'syllable'". The parent can't tell what is missing or how to fix it.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Picking a level that needs a recorded sound model with none recorded is either blocked or clearly warned at goal creation and review, naming what to record and where
- [x] #2 Start practice never shows a raw engine error: an unrunnable target is skipped or explained in plain words with a way to fix it
- [x] #3 Tests cover the missing-model warning and practice with an unrunnable target
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Engine: RoundBuilder.runnable_levels(ref, target, models); say-it drops isolation/syllable without a recorded model of one of the target's sounds; one plain-words reason (what to record, where) used by the planner skip and the API errors.
2. API: GoalTarget and Target responses carry recording_needs (level + sounds) for every sound level the approach runs that has no model. Drafts (pick from lists, SLP text, review edits) may hold such a level and are warned; approve, manual level change/reactivation refuse it with the plain reason; approach-change level moves skip unrunnable levels. Reference gains process_sounds so the pick screen can name the sounds of a pattern.
3. Web: Words & pictures gets a 'Sounds on their own' section to record isolation/syllable models (preselected by ?sound=&level=); pick-from-lists and goal review label the level options and warn with a link there; child page marks targets in practice that can't run; kid mode's empty-screen reasons lose the activity-id prefix.
4. SPEC 1.18: 9.2 (warn on drafts, refuse on approve/override), 10 (what a session shows), 11 (schedulers never move to an unrunnable level).
5. Tests first (pytest + vitest), then make types and make test.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decision, block vs warn: warn on drafts, refuse on approval. Pick from lists, pasted SLP goals and review edits may put a target at isolation or syllable with no recorded model; the level option reads 'needs your recording first' and a warning names the sound(s) and links to Words & pictures > Sounds on their own (/parent/words?level=..&sound=..#sound-models), so the parent can record and then approve. Blocking the choice outright would force the parent out of the goal flow and would lose the SLP's level on the LLM path.
Decision, API: approve, PATCH /targets level change and reactivation return 422 with the same plain sentence (what to record, where, or choose word level) when the level can't run. GoalTargetOut and TargetOut carry recording_needs (level, sounds, message) for every sound level the approach runs that has no model. ReferenceOut gains process_sounds so the pick screen can name a pattern's sounds before a draft exists.
Decision, LLM path: an isolation/syllable level from the SLP text is kept (not moved) with the warning; no note, since nothing was changed.
Decision, scheduler: no scheduler exists yet (TASK-12, Stage 2). SPEC 11 now says schedulers never move or suggest a level that can't run; app.children.runnable_levels(ref, approach, target, models) is the helper to use. Approach-change level moves already use it (only reachable through the same-approach preview with shipped content, since the say-it approaches take disjoint kinds).
Engine: RoundBuilder.runnable_levels(ref, target, models) replaces say-it's private model lookup; available_levels delegates to it. Planner skip reason for a missing model is a plain sentence (missing_model_reason); the generic 'can't run at level' text is reworded too. Kid mode's empty screen names activities ('Say it:') instead of ids.
New recording place: Words & pictures has a 'Sounds on their own' section (sound, level, optional label, record, list and delete), preselected from the link. Before this there was no UI to record a sound model at all, only the API.
SPEC 1.18: 7 (approach change), 9.2, 10 (targets that can't run), 11.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Isolation and syllable say-it levels with no recorded sound model are warned on drafts (pick from lists, SLP text, review) with what to record and a link to a new 'Sounds on their own' recorder on Words & pictures; approval, manual level changes, reactivation and approach-change moves refuse or avoid them server-side; practice skips such a target with a plain-words reason and the child page marks it. Verified with tests/api/test_sound_models.py (14), planner and media test updates, web sound-models.test.tsx (7) and a kid-mode test; make test and make types green. SPEC 1.18.
<!-- SECTION:FINAL_SUMMARY:END -->
