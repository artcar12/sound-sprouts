---
id: TASK-97
title: 'Grown-ups button: stronger tap feedback'
status: To Do
assignee: []
created_date: '2026-11-11 19:08'
labels:
  - frontend
  - ux
dependencies: []
references:
  - .agent-runs/REVIEW-ux2-synthesis.md
priority: low
ordinal: 105000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review round 2 synthesis 2026-11-11 (.agent-runs/REVIEW-ux2-synthesis.md, item 15), from screenshots 28. The first tap shows a faint 20% accent fill that fades after 700ms (styles.css:880-892, kid/gate.tsx TAP_GAP_MS); reviewers missed it. Built by TASK-45.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each tap toward the triple tap gives clearly visible feedback (stronger fill or three pips)
- [ ] #2 TASK-45 gate tests still pass
- [ ] #3 Tests cover the change; make test passes
<!-- AC:END -->
