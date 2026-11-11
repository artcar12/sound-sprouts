---
id: TASK-65
title: 'Child page as a daily hub: actions first, setup collapsed'
status: To Do
assignee: []
created_date: '2026-11-11 16:51'
labels:
  - frontend
  - ux
dependencies: []
priority: medium
ordinal: 73000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 15). The child page is a long stack with practice settings and approach above goals, mix-ups and checks, so the everyday actions are buried. TASK-50 orients a new parent once; this helps every visit.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Under the child's name, quick actions appear first: practise now, log a mix-up, review drafts (with a count), see progress
- [ ] #2 Current practice summary follows; practice settings and approach collapse under a Practice setup section, with any warnings still visible when collapsed
- [ ] #3 Layout works at 375px wide and keyboard and screen-reader order matches the visual order
- [ ] #4 Vitest covers the action order, the draft count and the collapsed setup with a warning
<!-- AC:END -->
