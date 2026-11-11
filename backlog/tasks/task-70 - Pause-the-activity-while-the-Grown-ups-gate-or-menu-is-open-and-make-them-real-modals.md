---
id: TASK-70
title: >-
  Pause the activity while the Grown-ups gate or menu is open, and make them
  real modals
status: To Do
assignee: []
created_date: '2026-11-11 16:52'
labels:
  - frontend
  - kid-mode
  - bug
dependencies: []
priority: high
ordinal: 78000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 20). In kid mode, activity timers, listening playback and the What did you hear timeout keep running behind the Grown-ups gate, and the gate and menu have no focus trap or focus restore. A correctness bug as much as UX. TASK-45 and TASK-43 covered opening the gate, not this.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Opening the gate or menu pauses the session clock, audio playback and any panel timeout; closing it resumes them where they were
- [ ] #2 The gate and menu trap focus while open, close with Escape, and return focus to where it was
- [ ] #3 Time spent in the gate does not count toward session length
- [ ] #4 Vitest covers pause and resume of each timer, playback pause and focus handling
<!-- AC:END -->
