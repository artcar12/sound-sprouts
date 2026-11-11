---
id: TASK-68
title: Help parents choose a goal source without clinical knowledge
status: To Do
assignee: []
created_date: '2026-11-11 16:52'
labels:
  - frontend
  - ux
dependencies: []
priority: medium
ordinal: 76000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 18). After adding a child the parent sees two equal buttons (pick from lists, paste SLP goals), then target kind, position, blend and level; child creation silently defaults the approach to the first entry. A parent without a speech therapist doesn't know where to start.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The next step offers three paths in plain words: written goals from a speech therapist, a known sound, or not sure (log mix-ups first)
- [ ] #2 Pick from lists shows the common sound choice first, with position, blend and level behind more specific options
- [ ] #3 The child form asks the parent to confirm the approach (or leave the suggested one) instead of defaulting silently
- [ ] #4 Wording via the text dictionary; tests cover each path
<!-- AC:END -->
