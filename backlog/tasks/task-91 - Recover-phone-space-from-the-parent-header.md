---
id: TASK-91
title: Recover phone space from the parent header
status: To Do
assignee: []
created_date: '2026-11-11 19:06'
labels:
  - frontend
  - ux
dependencies: []
references:
  - .agent-runs/REVIEW-ux2-synthesis.md
priority: medium
ordinal: 99000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review round 2 synthesis 2026-11-11 (.agent-runs/REVIEW-ux2-synthesis.md, item 9), from screenshots 02, 12, 36, 37, 39. On a 390px phone the brand row, Sign out and a nav that wraps take about 157 of 844px on every parent screen. Done TASK-43 chose wrap over scroll; this revisits it. Files: parent/ParentLayout.tsx, styles.css .topbar.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 On a 390x844 screen the header takes no more than about 90px
- [ ] #2 All nav destinations stay reachable in one tap or one menu open
- [ ] #3 Sign out moves into Settings or the menu
- [ ] #4 Tests cover the change; make test passes
<!-- AC:END -->
