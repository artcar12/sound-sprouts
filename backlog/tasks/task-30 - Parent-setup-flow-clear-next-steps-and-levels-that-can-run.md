---
id: TASK-30
title: 'Parent setup flow: clear next steps and levels that can run'
status: To Do
assignee: []
created_date: '2026-11-06 18:52'
labels:
  - frontend
  - ux
dependencies: []
ordinal: 30000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during the TASK-8 phone walkthrough on the deployed site (2026-11-06). Two problems got in the way of a parent's first session. (1) After adding a child, nothing tells the parent that the next step is to make a goal, and that targets only exist once a goal is approved. There are no suggested targets and no Approve button until a draft goal exists. (2) Pick from lists lets the parent choose a say-it target at Syllable or Isolation level, but those levels need a parent-recorded model of the sound. With none recorded, Start practice shows the raw engine error "say_it can't run at level 'syllable'". The parent can't tell what is missing or how to fix it. Plan the guided setup (child, goal, approve, practice) before building it.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A written plan for the post-add-child flow is agreed with the user before implementation (what the parent sees after adding a child and after approving a goal)
- [ ] #2 After adding a child with no approved goals, the child page tells the parent the next step and links straight to making a goal
- [ ] #3 Picking a level that needs a recorded sound model with none recorded is either blocked or clearly warned at goal creation and review, naming what to record and where
- [ ] #4 Start practice never shows a raw engine error: an unrunnable target is skipped or explained in plain words with a way to fix it
- [ ] #5 Tests cover the no-goal child page, the missing-model warning, and practice with an unrunnable target
<!-- AC:END -->
