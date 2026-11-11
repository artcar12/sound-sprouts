---
id: TASK-57
title: >-
  Everyday wording: remove clinical leftovers (kappa, scheduler numbers, SLP and
  IEP terms)
status: To Do
assignee: []
created_date: '2026-11-11 16:43'
labels:
  - frontend
  - ux
  - copy
dependencies: []
priority: medium
ordinal: 65000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 7). Leftovers from TASK-34.3 in the everyday term set: kappa in the scoring helper panel (text/plain.ts, AutoAssistPanel.tsx), the approach summary reading like scheduler config (80% over 20 tries, Close counts as 0.5), and unexplained SLP, motor-planning, IEP/IFSP.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The everyday set leads with percent agreement; kappa appears only in the clinical set or behind a 'what is this' detail
- [ ] #2 The approach summary uses plain wording (e.g. about 8 in 10 right lately) with exact numbers behind a detail
- [ ] #3 SLP, IEP/IFSP and motor-planning are spelled out or explained in the everyday set
- [ ] #4 text.test.tsx passes; owner reviews the new wording
<!-- AC:END -->
