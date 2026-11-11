---
id: TASK-81
title: >-
  Small form hints: date of birth, approach, listener check kind, rater Send,
  unsupported recorder
status: To Do
assignee: []
created_date: '2026-11-11 17:01'
labels:
  - frontend
  - ux
  - copy
dependencies: []
priority: low
ordinal: 89000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 31). Quick wins: no hint for date of birth or approach in the child form, for the listener check kind, for Send on the public rater page (rate/RatePage.tsx, not a parent form so outside TASK-49), and nothing explains an unsupported recorder.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each of these controls has a one-line hint from the text dictionary
- [ ] #2 The rater page's Send says what happens next
- [ ] #3 Browsers without recording support see a plain message saying recording isn't available here
- [ ] #4 text.test.tsx passes; vitest covers the unsupported recorder message
<!-- AC:END -->
