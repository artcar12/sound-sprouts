---
id: TASK-62
title: 'What did you hear panel: don''t vanish while the parent is reading'
status: To Do
assignee: []
created_date: '2026-11-11 16:43'
labels:
  - frontend
  - kid-mode
  - ux
dependencies: []
priority: medium
ordinal: 70000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 12). After the first explained panel, the What did you hear panel disappears after 6 s (activities/shared.tsx SecondTap), often while the parent is watching the child. Done TASK-32.2 only made the first panel untimed.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The panel's timer pauses while it is touched or focused, and the timeout is long enough to read (owner to confirm the value)
- [ ] #2 Skip details still closes it at once
- [ ] #3 Vitest covers pause on touch and the timeout
<!-- AC:END -->
