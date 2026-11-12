---
id: TASK-83
title: Checkbox and radio sizing everywhere
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 19:04'
updated_date: '2026-11-12 01:57'
labels:
  - frontend
  - ux
dependencies: []
references:
  - .agent-runs/REVIEW-ux2-synthesis.md
priority: high
ordinal: 91000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review round 2 synthesis 2026-11-11 (.agent-runs/REVIEW-ux2-synthesis.md, item 1), from screenshots 17, 39. The pattern checkbox renders as a big square centred above its text and listener-check radios are huge with labels running together. Root cause is one CSS gap: no rule for input[type=checkbox|radio]. Files: web/src/styles.css, parent/ConfusionAnalysis.tsx, parent/IntelligibilityPage.tsx.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Checkboxes and radios render at about 24px with accent color, beside their label, on every parent screen
- [x] #2 Pattern rows and listener-check radio rows use the label.check row layout
- [x] #3 No visual regression in other forms (checked on a 390px phone width)
- [x] #4 Tests cover the change; make test passes
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. styles.css: add one rule for input[type=checkbox] and input[type=radio] after the generic field rule (24px, width auto via fixed size, min-height 0, padding 0, flex none, accent-color var(--accent)), so every checkbox and radio gets the control size, not the text-field style.
2. ConfusionAnalysis pattern rows: label.row -> label.check. IntelligibilityPage listener-check kind radios and RatePage understood/not radios: plain label -> label.check.
3. Tests: styles.test.ts asserts the new rule; a source scan test asserts every checkbox/radio in web/src sits in a label.check or label.word-pick; component tests for the two parent screens check the row class.
4. Check at 390px in the browser pane (Settings, child form, confusion analysis, intelligibility, rate page), SPEC changelog entry, ruff/tsc/vitest, commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Added one rule in styles.css after the generic input/select/textarea rule: input[type=checkbox], input[type=radio] get 24px square, min-height 0, padding 0, margin 0, flex none, accent-color var(--accent). The older label.check input / label.word-pick input rule is left as is (now redundant) to keep the diff away from label.check, which the separate Settings alignment item (review Tier 1 item 8) may touch.
Pattern rows in ConfusionAnalysis moved from label.row to label.check; the listener check kind radios (IntelligibilityPage) and the rater page radios (RatePage, also listener-facing) got label.check.
Tests: new web/src/check-rows.test.ts checks the CSS rule and its order after the field rule, and scans every non-test .tsx for a checkbox/radio whose nearest open label is not label.check or label.word-pick (confirmed it fails when IntelligibilityPage loses the class). confusion-analysis and intelligibility tests assert the row class.
390px check: static harness with the real styles.css and the components' markup in the browser pane; every checkbox/radio measures 24x24 beside its text, text inputs, select and textarea still 44px tall and full width. Not checked against the live app (no backend running in this worktree).
SPEC 3.2 bullet and changelog 1.83. ruff, tsc and the touched vitest files pass; full make test not run.

Review nits: 'centered' in the styles.css comment; the scan regex in check-rows.test.ts now tolerates attributes before type. Local main had no new commits (already merged at a0676ea), so no SPEC renumbering; SPEC stays 1.83. Full web vitest: 52 files, 869 tests passed, no Errors line (an earlier full run had one failure in children.test.tsx, 'refuses an inverted range...', expected '5' to be '14'; it passes alone and on the rerun, and jsdom doesn't load styles.css, so it's load flakiness, not this change). tsc and ruff pass.

make test parts all pass: ruff, pytest (1482 passed), tsc, full web vitest (869 passed).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Checkboxes and radios were picking up the text-field style (full width, 44px tall, padded) inside column labels, so they rendered as big boxes centered above their text. One styles.css rule now sizes every checkbox and radio at 24px with accent-color var(--accent), no padding or min-height. The confusion analysis pattern rows, the listener check kind radios and the rater page radios use the label.check row, so each control sits beside its label. New check-rows.test.ts checks the rule and scans every component for a checkbox or radio outside a label.check or label.word-pick row; the confusion analysis and intelligibility tests assert the row class. Verified at 390px in the browser pane with the real stylesheet and the components' markup: controls 24x24 beside their text, text fields, select and textarea unchanged at 44px and full width. SPEC 3.2 bullet and changelog 1.83. ruff, pytest, tsc and full vitest pass. Known gap: Settings rows still center the checkbox against multi-line text (review item 8, separate task).
<!-- SECTION:FINAL_SUMMARY:END -->
