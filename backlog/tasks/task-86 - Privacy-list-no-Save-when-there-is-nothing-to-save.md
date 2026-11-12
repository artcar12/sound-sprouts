---
id: TASK-86
title: 'Privacy list: no Save when there is nothing to save'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-11 19:05'
updated_date: '2026-11-12 01:19'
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
- [ ] #1 Save the list is disabled with a visible reason (TASK-49 pattern) when the list is unchanged
- [ ] #2 While the list is empty, Add a name is the primary action
- [ ] #3 Tests cover the change; make test passes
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
<!-- SECTION:NOTES:END -->
