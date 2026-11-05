---
id: TASK-14
title: Approach switching
status: To Do
assignee: []
created_date: '2026-11-05 19:29'
labels: []
milestone: m-1
dependencies:
  - TASK-12
references:
  - docs/SPEC.md
ordinal: 14000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Changing a child's treatment approach (SPEC.md section 7).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Targets whose kind the new approach supports are kept at their level with scheduler state reset and a LevelChange reason approach_change; unsupported targets are shown to the parent and archived on confirmation
- [ ] #2 The three approaches all run end to end (Stage 2 done when)
<!-- AC:END -->
