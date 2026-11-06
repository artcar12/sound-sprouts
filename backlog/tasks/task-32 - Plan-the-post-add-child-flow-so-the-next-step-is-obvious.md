---
id: TASK-32
title: Plan the post-add-child flow so the next step is obvious
status: To Do
assignee: []
created_date: '2026-11-06 18:54'
labels:
  - frontend
  - ux
dependencies: []
ordinal: 32000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during the TASK-8 phone walkthrough on the deployed site (2026-11-06). After adding a child, nothing tells the parent that the next step is to make a goal, and that targets only exist once a goal is approved. There are no suggested targets and no Approve button until a draft goal exists, so a first-time parent gets stuck. The user wants a plan for this flow before anything is built.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A written plan for the setup flow (add child, make goal, approve, start practice) is agreed with the user before implementation
- [ ] #2 After adding a child with no approved goals, the child page tells the parent the next step and links straight to making a goal
- [ ] #3 After approving a goal, the parent is pointed to Start practice
- [ ] #4 Tests cover the no-goal child page and the post-approve prompt
<!-- AC:END -->
