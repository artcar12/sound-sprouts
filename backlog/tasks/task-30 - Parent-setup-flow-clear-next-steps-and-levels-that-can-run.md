---
id: TASK-30
title: 'Say-it levels that need a recorded sound model: block or explain'
status: To Do
assignee: []
created_date: '2026-11-06 18:52'
updated_date: '2026-11-06 18:54'
labels:
  - frontend
  - ux
dependencies: []
ordinal: 30000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during the TASK-8 phone walkthrough on the deployed site (2026-11-06). Pick from lists lets a parent choose a say-it target at Syllable or Isolation level, but those levels need a parent-recorded model of the sound. With none recorded, Start practice shows the raw engine error "say_it can't run at level 'syllable'". The parent can't tell what is missing or how to fix it.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Picking a level that needs a recorded sound model with none recorded is either blocked or clearly warned at goal creation and review, naming what to record and where
- [ ] #2 Start practice never shows a raw engine error: an unrunnable target is skipped or explained in plain words with a way to fix it
- [ ] #3 Tests cover the missing-model warning and practice with an unrunnable target
<!-- AC:END -->
