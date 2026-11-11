---
id: TASK-66
title: 'One recording pattern everywhere: start, stop, preview, save, record again'
status: To Do
assignee: []
created_date: '2026-11-11 16:51'
labels:
  - frontend
  - ux
dependencies: []
priority: medium
ordinal: 74000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 16). Recording works three different ways: hold-to-record for mix-ups (the hold can be lost to the mic permission prompt), tap-start then stop-and-save at once for sound models, start/stop/preview/save for listener checks. Failed uploads can lose the clip.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Mix-up audio, sound model recordings and listener check recordings use one shared recorder control with start, stop, preview, save and record again
- [ ] #2 A failed upload keeps the clip and offers to try saving again
- [ ] #3 Each recorder says whose voice it is recording (the child, or you)
- [ ] #4 Vitest covers the shared control, including a denied mic permission and a failed upload
<!-- AC:END -->
