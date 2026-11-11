---
id: TASK-67
title: 'Protect unsaved edits: leave guard and undo on remove'
status: To Do
assignee: []
created_date: '2026-11-11 16:52'
labels:
  - frontend
  - ux
dependencies: []
priority: medium
ordinal: 75000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 17). Draft goal edits, pasted SLP goals and the child form are lost on navigation (including the picture and recording links on the goal review page), and removing a target has no undo. TASK-54 reduces the risk on goal review but not elsewhere.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Leaving a page with unsaved edits (goal review, paste SLP goals, child form) asks first, both for in-app navigation and a browser close or reload
- [ ] #2 Removing a target from a draft can be undone for a few seconds
- [ ] #3 Detours from goal review (add a picture or recording) offer a way back to the goal
- [ ] #4 Tests cover the leave guard, undo and the return path
<!-- AC:END -->
