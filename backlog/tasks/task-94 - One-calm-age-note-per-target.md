---
id: TASK-94
title: One calm age note per target
status: To Do
assignee: []
created_date: '2026-11-11 19:07'
labels:
  - frontend
  - ux
dependencies: []
references:
  - .agent-runs/REVIEW-ux2-synthesis.md
priority: medium
ordinal: 102000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review round 2 synthesis 2026-11-11 (.agent-runs/REVIEW-ux2-synthesis.md, item 12), from screenshots 08, 11. 'Most children say it by 4 years' is followed by a gold-ruled 'Past the usual age' warning that repeats the same fact with alarm styling. Files: parent/describe.tsx (NormLine), parent/GoalReview.tsx (FlagView), text.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each target shows one combined age line in calm styling
- [ ] #2 Warning styling is used only for something the parent must act on
- [ ] #3 Tests cover the change; make test passes
<!-- AC:END -->
