---
id: TASK-89
title: 'Parent menu: end-session action first'
status: To Do
assignee: []
created_date: '2026-11-11 19:06'
labels:
  - frontend
  - ux
dependencies:
  - TASK-70
references:
  - .agent-runs/REVIEW-ux2-synthesis.md
priority: high
ordinal: 97000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review round 2 synthesis 2026-11-11 (.agent-runs/REVIEW-ux2-synthesis.md, item 7), from screenshots 30. In the kid-mode parent menu the solid button is 'Keep practicing' (the dismiss); 'End the session now' and 'Back to the parent area' are outlines and their difference is unclear. File: kid/KidMode.tsx menu. Extends TASK-70.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Ending the session is the primary button, with wording such as 'Finish and save practice'
- [ ] #2 'Back to the parent area' says it leaves the session open
- [ ] #3 Keep practicing is secondary
- [ ] #4 Tests cover the change; make test passes
<!-- AC:END -->
