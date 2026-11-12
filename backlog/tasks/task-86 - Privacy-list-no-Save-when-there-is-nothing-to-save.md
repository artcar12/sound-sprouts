---
id: TASK-86
title: 'Privacy list: no Save when there is nothing to save'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 19:05'
updated_date: '2026-11-12 01:52'
labels:
  - frontend
  - ux
dependencies: []
references:
  - .agent-runs/REVIEW-ux2-synthesis.md
priority: high
ordinal: 94000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review round 2 synthesis 2026-11-11 (.agent-runs/REVIEW-ux2-synthesis.md, item 4), from screenshots 37. A solid green Save the list sits next to 'The list is empty.' File: parent/PrivacyPage.tsx.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Save the list is disabled with a visible reason (TASK-49 pattern) when the list is unchanged
- [x] #2 While the list is empty, Add a name is the primary action
- [x] #3 Tests cover the change; make test passes
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. In PrivacyPage, compare the cleaned rows (trimmed, blanks dropped, as the save sends them) with the last loaded/saved list to know whether anything changed.
2. Hold Save back with useFieldHints (TASK-49): a 'changes' blocker whose message says there is nothing new to save (or that a blank row needs a name typed); show hints.error under the button row; Save click goes through hints.guard.
3. While the list is empty, Add a name gets the primary style and Save secondary.
4. New text keys in text/parent/fieldHints.ts.
5. Tests in web/src/parent/privacy-list.test.tsx; SPEC changelog entry; ruff, tsc, vitest.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
PrivacyPage compares the cleaned rows (what Save sends) with terms.data. Save uses useFieldHints with one 'changes' blocker and no field of its own: hints.error renders under the button row, hints.guard wraps the click. Two messages in text/parent/fieldHints.ts: unchanged, and blank new row. Removing every name is a change, so saving an empty list still works. Add a name is primary and Save secondary while rows is empty. Tests: web/src/parent/privacy-list.test.tsx (new); words, data-rights, field-hints, text tests still pass; tsc and ruff clean. SPEC 1.83.

Review fixes: Save keeps primary after removing every name (empty = no rows and unchanged); empty-list message 'Nothing new to save: add a name first.'; blank-row blocker spreads hints.input on the first blank input so a try focuses it and marks it aria-invalid; failed-save test (PUT 500: banner shows, Save not aria-disabled, second click sends again). Local main had not moved (a0676ea), no merge needed. Validation: make test lint and pytest (1482 passed) green; web-test 46 files/817 tests passed but 6 files hit vitest worker start timeouts under machine load, rerun alone with --maxWorkers=1: 6 files/53 tests passed. tsc clean.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Privacy list Save the list is held back with the TASK-49 field-hint pattern (aria-disabled, reason on a try or focus) while what it would send matches the saved list. Reasons: unchanged, empty list ('add a name first'), or a blank new row (focused and marked). While the list is empty and unchanged, Add a name is the primary button; after removing every name Save keeps the lead. Verified with web/src/parent/privacy-list.test.tsx (3 tests incl. failed save), existing words/data-rights/field-hints/text tests, tsc, ruff, pytest. SPEC 1.83.
<!-- SECTION:FINAL_SUMMARY:END -->
