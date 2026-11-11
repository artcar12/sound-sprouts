---
id: TASK-63
title: Check practice is runnable before handing over to kid mode
status: To Do
assignee: []
created_date: '2026-11-11 16:50'
labels:
  - frontend
  - ux
dependencies: []
priority: high
ordinal: 71000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 13). Start practice is always shown on the child page (ChildPage.tsx). With no approved goal, or approved targets missing a recording or picture they need, the parent hands over the phone and the child hits 'Nothing to practise yet', and the only way out is the Grown-ups gate. Builds on TASK-30 and TASK-32.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 When practice can't run, the child page's primary action names the missing setup step (review a draft, add a recording, add a picture) and links to it instead of Start practice
- [ ] #2 The server stays the authority: if kid mode still finds nothing to practise, it offers a grown-up path straight to the section that needs fixing
- [ ] #3 Wording via the text dictionary in both term sets; tests cover no approved goal, missing recording and the ready state
<!-- AC:END -->
