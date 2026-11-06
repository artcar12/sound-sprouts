---
id: TASK-31
title: 'Setting to hide SLP review badges, off by default'
status: To Do
assignee: []
created_date: '2026-11-06 18:52'
labels:
  - frontend
  - ux
dependencies: []
ordinal: 31000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The Unreviewed badge (ReviewBadge in web/src/ui.tsx) appears next to nearly every approach, process and norm, because none of the seed reference data has had SLP review yet (TASK-26). For a parent using the app day to day it is noise. SPEC.md section 1 currently says unreviewed entries are labeled in the app, so this changes the spec: the label becomes an opt-in setting.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A household setting turns the review badges (Unreviewed and SLP changed) on or off
- [ ] #2 The setting defaults to off for new and existing households
- [ ] #3 With it off no review badges show anywhere in parent mode; with it on they show as today
- [ ] #4 SPEC.md is updated to describe the setting and its default, with a changelog entry
- [ ] #5 Tests cover both states and the default
<!-- AC:END -->
