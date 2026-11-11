---
id: TASK-87
title: Opaque sticker reward with a visible prompt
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
ordinal: 95000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review round 2 synthesis 2026-11-11 (.agent-runs/REVIEW-ux2-synthesis.md, item 5), from screenshots 26. The speaker, model word and faded score buttons show through behind the sticker, and 'Sticker!' overlaps the speaker. 'Tap to keep going' exists only as an aria-label. Files: kid/KidMode.tsx reward markup, styles.css .reward.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The reward has an opaque backdrop or card; nothing from the activity shows through
- [ ] #2 Sticker and caption have their own space
- [ ] #3 A visible 'Tap to keep going' line is shown
- [ ] #4 Tests cover the change; make test passes
<!-- AC:END -->
