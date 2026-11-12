---
id: TASK-84
title: Quiet destructive buttons
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 19:04'
updated_date: '2026-11-12 02:06'
labels:
  - frontend
  - ux
dependencies: []
references:
  - .agent-runs/REVIEW-ux2-synthesis.md
priority: high
ordinal: 92000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review round 2 synthesis 2026-11-11 (.agent-runs/REVIEW-ux2-synthesis.md, item 2), from screenshots 17b, 21, 08, 09. Solid dark red is the strongest color on three screens: full-width Delete under every mix-up, Delete on a saved household word, Throw away draft sized like Approve. Files: web/src/ui.tsx (ConfirmButton), parent/ConfusionPage.tsx, parent/HouseholdWords.tsx, parent/GoalReview.tsx, styles.css.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 ConfirmButton gains a quiet (outline or text) danger variant
- [x] #2 Per-row deletes and Throw away draft use the quiet variant and keep the confirm step
- [x] #3 Solid red stays only on the confirm itself and Remove child
- [x] #4 Tests cover the change; make test passes
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. ConfirmButton: replace boolean danger with danger?: "quiet" | "solid". Quiet = outline button (error-ink text and border on panel, align-self start so it never stretches full width in a column stack); solid = today's filled red. The confirm step's own Yes button stays solid red for either variant.
2. Call sites: Remove child keeps solid. Every other danger use (mix-up Delete, household word Delete, Throw away draft, sound model / recording Delete, listener check and answer Delete, shorter retention save, discard refused sync) becomes quiet, per AC #3 (solid red only on the confirm and Remove child).
3. styles.css: add button.danger-quiet rule next to button.danger.
4. Tests: ConfirmButton unit test (quiet start, solid confirm, cancel); page tests for mix-up Delete, household word Delete, Throw away draft (quiet) and Remove child (solid).
5. SPEC changelog entry; ruff, tsc, vitest.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
ConfirmButton's boolean danger is now danger?: "quiet" | "solid". Quiet renders button.danger-quiet (outline: panel fill, 1.5px error-ink border and text, align-self: flex-start so it no longer stretches full width in a column stack such as the mix-up list). The confirm step's own button stays solid red (button.danger) for both variants. Remove child uses solid; all other ConfirmButton danger uses (mix-up Delete, household word Delete, Throw away draft, sound model and word recording Delete, listener check and answer Delete, shorter retention save, discard refused sync items) use quiet.
Judgment call: PrivacyPage's Delete everything (household delete, its own two-step flow, not a ConfirmButton) keeps solid red as the Remove child analogue; noted in SPEC 1.83. RecordClip's red Stop is not destructive and is unchanged.
Tests: new web/src/confirm-button.test.tsx (variants, solid confirm, cancel); class assertions in confusion, household-words, goals (Throw away draft quiet, Approve primary, confirm solid, cancel does not archive) and data-rights (Remove child solid).
Checks: ruff check/format OK, tsc OK, 13 vitest files green with --maxWorkers=1 (goals, confusion, household-words, data-rights, intelligibility, sound-models, settings, words, children, text, session, kid/sync, confirm-button). Full make test was started in the background but died after ruff under load, so the full web suite and pytest were not run (no backend change).

Correction: the background make test did finish (17 min pytest under load). Results: ruff OK, pytest 1482 passed, tsc OK, vitest 50 files / 847 tests passed with 2 Errors, both 'Failed to start forks worker' timeouts (kid/gate.test.tsx, practice-ready.test.tsx never ran). Rerun of those two with --maxWorkers=1: 2 files / 27 tests passed, no Errors.

Review fixes: align-self: flex-start moved from the base button.danger-quiet rule to .stack > button.danger-quiet, so the quiet Delete in WordsPage's sound-models row (li.row.wrap with audio) aligns normally; confirm-button test now asserts a primary confirm when danger is omitted. Coordinator accepted keeping the privacy page's Delete everything solid red (household-wide equivalent of Remove child), pending any owner objection. Merged main (TASK-83, 86, 89, 90); SPEC entry renumbered to 1.87, Version line 1.87. After merge: tsc OK; 11 vitest files (confirm-button, confusion, data-rights, goals, household-words, style, text, kid/sync, intelligibility, settings, words) 146 tests passed with --maxWorkers=1, no Errors line.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
ConfirmButton's danger prop is now "quiet" | "solid". Quiet is a red outline (button.danger-quiet, not stretched full width in column stacks) used for per-row deletes (mix-ups, household words, sound models and recordings, listener checks and answers), Throw away draft, the shorter-retention save and discarding refused sync items. The confirm step is unchanged and its confirm button stays solid red; Remove child (and the privacy page's Delete everything, accepted by the coordinator) keep the solid start. SPEC 1.87. Verified with a new confirm-button test plus class assertions in confusion, household-words, goals and data-rights tests; full make test before the merge (ruff, pytest 1482, tsc, vitest 847 with two worker-start timeouts that passed on rerun) and tsc plus 11 vitest files after the merge.
<!-- SECTION:FINAL_SUMMARY:END -->
