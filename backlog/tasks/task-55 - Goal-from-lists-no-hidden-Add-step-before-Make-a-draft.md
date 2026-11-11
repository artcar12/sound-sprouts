---
id: TASK-55
title: 'Goal from lists: no hidden Add step before Make a draft'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:42'
updated_date: '2026-11-11 19:24'
labels:
  - frontend
  - ux
dependencies: []
priority: high
ordinal: 63000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 5). After choosing a sound, position and level, Make a draft stays disabled until the parent taps the secondary 'Add to the goal' (GoalFromLists.tsx), which likely cost the owner the /s/ goal on 2026-11-11. The same target can also be added twice.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 When the current selection is valid, the primary button includes it in the draft (and says what it will add), so one tap makes the draft
- [x] #2 Add becomes 'add another' and cannot add the same target twice
- [x] #3 Vitest covers making a draft with no Add tap, adding several targets and the duplicate guard
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. GoalFromLists.tsx: a pick's identity is kind + process/phoneme + position + in_cluster (level ignored: one target at two levels is still the same target; the engine has no duplicate merge for lists).
2. The primary button sends the listed picks plus the current selection when it is valid and not already listed; its label then names it ('Add {target} and make a draft'), else 'Make a draft'. Enabled when that combined list is non-empty.
3. The secondary Add becomes 'Add, then pick another': adds the current selection and clears the sound/pattern choice. Disabled when nothing valid is chosen or the target is already listed, with an 'Already in this goal' hint.
4. Text: new keys in text/parent/goalFromLists.ts (common, so no term-set changes).
5. Vitest in goals.test.tsx: one-tap draft, several targets, duplicate guard; update the existing test.
6. SPEC: section 3.1 is the text dictionary and section 8 does not describe the pick screen's buttons, so no SPEC change unless review asks.
7. make test.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented in GoalFromLists.tsx: samePick() compares kind, process, phoneme, position and in_cluster (not level). The current selection, when valid and not already listed, is 'pending': Make a draft sends picks plus pending and is labelled 'Add {target} and make a draft' (target via targetTitle, so it follows the terms setting); with nothing pending it reads 'Make a draft'. The secondary button is 'Add, then pick another': adds pending and clears the sound/pattern select; disabled for an invalid or duplicate selection, with an 'already in the goal' hint. create.run() now takes the picks as an argument. Text: addAnother, alreadyInGoal, addAndMakeDraft added to text/parent/goalFromLists.ts; the unused 'add' key removed. Tests (goals.test.tsx): existing test now makes the draft with one tap; new tests for the disabled state, several targets (incl. same sound, other kind) and the duplicate guard across levels. SPEC unchanged: 3.1 is the text dictionary and section 8 doesn't describe the pick screen's buttons.
Verification: ruff, pytest and tsc pass (make test reached web-test). Full vitest under heavy machine load: 360/360 tests that ran passed, but some files never started (vitest-pool 'Timeout waiting for worker to respond'); goals.test.tsx (13) and text tests pass when run alone.

Review round 1: sound-models.test.tsx still clicked the removed 'Add to the goal' (2 tests); both now click 'Add, then pick another' (the first keeps its list check, then Make a draft). Label changed to 'Add {target}, then make a draft' (read badly with blends). sound-models, goals and text tests: 3 files, 39 tests pass, no Errors line (--maxWorkers=1 --testTimeout=60000); tsc clean. No other references to the old label in the repo.

Finalize: merged local main (clean). On the merged tree tsc is clean and sound-models, goals and text tests pass (3 files, 42 tests, no Errors line, --maxWorkers=1 --testTimeout=60000). Reviewer passed round 2.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Pick from lists no longer hides an Add step. Make a draft now sends the current valid selection with the listed targets and says what it adds ('Add {target}, then make a draft'), so one tap makes the draft. The secondary button is 'Add, then pick another': it adds the target and clears the choice, and is disabled (with an 'already in the goal' hint) for a target already listed, whatever its level. Changes are in GoalFromLists.tsx and text/parent/goalFromLists.ts. Verified with vitest in goals.test.tsx (one-tap draft, buttons off with nothing chosen, several targets including the same sound as another kind, duplicate guard across levels), sound-models.test.tsx updated for the new button, text tests and tsc, all on the merged tree. No SPEC change: no section describes this screen's buttons.
<!-- SECTION:FINAL_SUMMARY:END -->
