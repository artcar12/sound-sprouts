---
id: TASK-88
title: Readable disabled buttons
status: To Do
assignee: []
created_date: '2026-11-11 19:05'
labels:
  - frontend
  - ux
dependencies: []
references:
  - .agent-runs/REVIEW-ux2-synthesis.md
priority: high
ordinal: 96000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review round 2 synthesis 2026-11-11 (.agent-runs/REVIEW-ux2-synthesis.md, item 6), from screenshots 13, 15, 05. 50% opacity turns white-on-green into pale unreadable text. File: styles.css around line 277.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Disabled buttons use a neutral fill and a darker grey label that still reads as unavailable
- [ ] #2 Label contrast is at least 4.5:1
- [ ] #3 Tests cover the change; make test passes
<!-- AC:END -->
