---
id: TASK-84
title: Quiet destructive buttons
status: To Do
assignee: []
created_date: '2026-11-11 19:04'
labels:
  - frontend
  - ux
dependencies: []
references:
  - .agent-runs/REVIEW-ux2-synthesis.md
priority: high
ordinal: 92000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review round 2 synthesis 2026-11-11 (.agent-runs/REVIEW-ux2-synthesis.md, item 2), from screenshots 17b, 21, 08, 09. Solid dark red is the strongest color on three screens: full-width Delete under every mix-up, Delete on a saved household word, Throw away draft sized like Approve. Files: web/src/ui.tsx (ConfirmButton), parent/ConfusionPage.tsx, parent/HouseholdWords.tsx, parent/GoalReview.tsx, styles.css.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 ConfirmButton gains a quiet (outline or text) danger variant
- [ ] #2 Per-row deletes and Throw away draft use the quiet variant and keep the confirm step
- [ ] #3 Solid red stays only on the confirm itself and Remove child
- [ ] #4 Tests cover the change; make test passes
<!-- AC:END -->
