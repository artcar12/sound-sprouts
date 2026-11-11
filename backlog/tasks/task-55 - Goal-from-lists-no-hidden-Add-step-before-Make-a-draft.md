---
id: TASK-55
title: 'Goal from lists: no hidden Add step before Make a draft'
status: To Do
assignee: []
created_date: '2026-11-11 16:42'
labels:
  - frontend
  - ux
dependencies: []
priority: high
ordinal: 63000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 5). After choosing a sound, position and level, Make a draft stays disabled until the parent taps the secondary 'Add to the goal' (GoalFromLists.tsx), which likely cost the owner the /s/ goal on 2026-11-11. The same target can also be added twice.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 When the current selection is valid, the primary button includes it in the draft (and says what it will add), so one tap makes the draft
- [ ] #2 Add becomes 'add another' and cannot add the same target twice
- [ ] #3 Vitest covers making a draft with no Add tap, adding several targets and the duplicate guard
<!-- AC:END -->
