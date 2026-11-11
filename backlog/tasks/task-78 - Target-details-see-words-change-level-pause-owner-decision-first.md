---
id: TASK-78
title: 'Target details: see words, change level, pause (owner decision first)'
status: To Do
assignee: []
created_date: '2026-11-11 17:00'
updated_date: '2026-11-11 17:03'
labels:
  - frontend
  - ux
dependencies: []
priority: low
ordinal: 86000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 28). Targets on the child page are static text, though the API supports level changes. Whether parents should change levels by hand is a product decision for the owner.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Owner decision recorded: allow manual level changes and pausing a target, or not
- [ ] #2 If allowed: each target opens a detail view with its words, current level, a level change and a pause, with changes recorded like automatic level changes
- [ ] #3 Tests cover whatever the owner chose
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-11-11 owner decision: yes to both, parents may change a target's level by hand and pause a target.
<!-- SECTION:NOTES:END -->
