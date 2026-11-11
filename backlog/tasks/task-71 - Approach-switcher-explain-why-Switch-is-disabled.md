---
id: TASK-71
title: 'Approach switcher: explain why Switch is disabled'
status: To Do
assignee: []
created_date: '2026-11-11 16:56'
labels:
  - frontend
  - ux
dependencies: []
priority: low
ordinal: 79000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 21). On the child page, Switch approach stays disabled until 'Put away these targets' is ticked, with nothing linking the two. Not covered by TASK-49's form list.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 While Switch is disabled, the switcher says the put-away box must be ticked first, tied to the button for screen readers
- [ ] #2 Vitest covers the disabled hint and enabling after ticking
<!-- AC:END -->
