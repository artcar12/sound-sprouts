---
id: TASK-85
title: Stray space in 'One sound at a time .'
status: To Do
assignee: []
created_date: '2026-11-11 19:05'
labels:
  - frontend
  - ux
dependencies: []
references:
  - .agent-runs/REVIEW-ux2-synthesis.md
priority: high
ordinal: 93000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review round 2 synthesis 2026-11-11 (.agent-runs/REVIEW-ux2-synthesis.md, item 3), from screenshots 05, 06, 07. RefLabel in web/src/ui.tsx renders a space before ReviewBadge even when no badge shows.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The space is rendered only together with the badge
- [ ] #2 A test covers the label with and without a badge
- [ ] #3 Tests cover the change; make test passes
<!-- AC:END -->
