---
id: TASK-33
title: Grown-ups hold button does nothing on a phone
status: To Do
assignee: []
created_date: '2026-11-06 18:55'
labels:
  - frontend
  - bug
dependencies: []
ordinal: 33000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during the TASK-8 phone walkthrough on the deployed site (2026-11-06): in kid mode, pressing and holding the Grown-ups corner button during a game does nothing, so a parent can't get back to the parent area. HoldButton (web/src/kid/gate.tsx) starts a 2 second timer on pointerdown and clears it on pointerup, pointerleave and pointercancel. Likely cause, not yet confirmed: on touch the browser cancels the press as a scroll or gesture when the finger drifts slightly (the button has touch-action: manipulation and does not capture the pointer), so the timer resets. Mouse testing in a desktop browser would not show this.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Holding Grown-ups for 2 seconds opens the parent gate on a real phone (Android Chrome and iOS Safari) at every kid-mode screen, including mid-game
- [ ] #2 A small finger drift during the hold does not cancel it; lifting early still cancels
- [ ] #3 The root cause is confirmed and recorded in the task notes
- [ ] #4 Tests cover a hold with pointer cancel or leave events and a completed hold
<!-- AC:END -->
