---
id: TASK-32
title: First-run walkthrough for parents (plan first)
status: To Do
assignee: []
created_date: '2026-11-06 18:54'
updated_date: '2026-11-07 01:16'
labels:
  - frontend
  - ux
dependencies:
  - TASK-34.1
ordinal: 32000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From the TASK-8 phone walkthrough (2026-11-06). A first-time parent gets stuck: after adding a child, nothing says the next step is to make a goal, that targets only exist once a goal is approved, or how to score a session. There are no suggested targets and no Approve button until a draft goal exists. The user wants a guided walkthrough that explains each step in context (add child, make goal, approve, start practice, score attempts), planned before anything is built. Wording should come from the plain-language dictionary (TASK-34).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A written plan for the walkthrough (steps, where it appears, how it is dismissed and reopened) is agreed with the user before implementation
- [ ] #2 After adding a child with no approved goals, the child page tells the parent the next step and links straight to making a goal
- [ ] #3 After approving a goal, the parent is pointed to Start practice
- [ ] #4 The first session explains the scoring buttons and the optional What did you hear panel
- [ ] #5 The walkthrough can be skipped and reopened later
- [ ] #6 Tests cover the no-goal child page, the post-approve prompt and skip and reopen
<!-- AC:END -->
