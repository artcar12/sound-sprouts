---
id: TASK-34.1
title: >-
  Text dictionary for all parent and kid UI wording, runtime-swappable
  (TASK-34a)
status: To Do
assignee: []
created_date: '2026-11-07 01:16'
labels:
  - frontend
  - ux
dependencies: []
parent_task_id: TASK-34
ordinal: 36000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
First step of TASK-34 (read its plan before starting; implementation waits until the owner has agreed it, TASK-34 AC #1). About 300 user-facing strings sit inline in about 25 components, with small label maps in web/src/reference.ts, web/src/parent/describe.tsx, web/src/kid/KidMode.tsx, web/src/kid/errorTypes.ts and web/src/kid/feedback.ts. Plain-language wording (TASK-34c) and the clinical-terms toggle (TASK-34b) both need that text in one swappable place first. This ticket is a pure move: today's wording is kept exactly, so the existing tests double as the refactor check. Text the server sends (HTTP error details, planner skip reasons, LLM unmapped reasons) stays server-side unless the owner decides otherwise.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Every user-facing string in parent mode and kid mode comes from the dictionary (typed modules under web/src/text, as in the TASK-34 plan); none are left inline in components or in local label maps
- [ ] #2 The wording shown is unchanged from before the move; existing tests pass without text changes
- [ ] #3 The active dictionary is swappable at runtime through React context: a test swaps sets and sees every consumer re-render without a reload
- [ ] #4 The dictionary has a terms-neutral common part and plain and clinical term sets; interpolation and plurals work as the plan describes
- [ ] #5 A test fails if a dictionary key used in the UI is missing from either the plain or clinical set (also: the two sets have the same keys, no empty values, placeholders match)
- [ ] #6 Kid feedback lines in the dictionary are still checked against FEEDBACK_BANNED
- [ ] #7 SPEC.md describes the dictionary and the terms toggle, with a changelog entry
<!-- AC:END -->
