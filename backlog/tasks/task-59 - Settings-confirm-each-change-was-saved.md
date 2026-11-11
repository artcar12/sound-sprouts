---
id: TASK-59
title: 'Settings: confirm each change was saved'
status: To Do
assignee: []
created_date: '2026-11-11 16:43'
labels:
  - frontend
  - ux
dependencies: []
priority: low
ordinal: 67000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 9). Display choices save instantly with no confirmation, and the retention setting needs a Save that appears late, so parents can't tell what took effect.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each instantly-saved setting shows a short Saved status after it changes, and an error if it fails
- [ ] #2 Settings that need an explicit Save say so before the parent leaves the field
- [ ] #3 Vitest covers saved and failed states
<!-- AC:END -->
