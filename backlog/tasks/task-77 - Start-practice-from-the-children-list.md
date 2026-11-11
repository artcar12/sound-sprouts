---
id: TASK-77
title: Start practice from the children list
status: To Do
assignee: []
created_date: '2026-11-11 16:59'
updated_date: '2026-11-11 19:12'
labels:
  - frontend
  - ux
dependencies:
  - TASK-63
priority: low
ordinal: 85000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 27). Starting practice needs opening the child page first; the children list could offer it directly. Must reuse TASK-63's readiness check so it can't strand the child on an empty screen.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each child on the children list has a start practice action when practice can run, and the needed setup step when it can't
- [ ] #2 Vitest covers both states
- [ ] #3 Each child card shows what is being practiced (for example 'practicing k and s') (UX round 2, .agent-runs/REVIEW-ux2-synthesis.md 'Already covered')
<!-- AC:END -->
