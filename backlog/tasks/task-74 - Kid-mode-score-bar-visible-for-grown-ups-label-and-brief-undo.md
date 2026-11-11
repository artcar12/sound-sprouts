---
id: TASK-74
title: 'Kid mode score bar: visible ''for grown-ups'' label and brief undo'
status: To Do
assignee: []
created_date: '2026-11-11 16:58'
updated_date: '2026-11-11 19:12'
labels:
  - frontend
  - kid-mode
  - ux
dependencies: []
priority: medium
ordinal: 82000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 24). The scoring buttons sit within the child's reach with no visible sign they are for the grown-up, and a mis-tap can't be undone (activities/shared.tsx ScoreBar).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The score bar has a small visible label marking it for grown-ups
- [ ] #2 The last score can be undone for a few seconds, and an undone score is not counted or sent
- [ ] #3 Vitest covers the label, undo within the window and no undo after it
- [ ] #4 Score buttons are visually fenced off from the kid area (UX round 2, .agent-runs/REVIEW-ux2-synthesis.md 'Already covered')
<!-- AC:END -->
