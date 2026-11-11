---
id: TASK-50
title: 'App intro explainer on first sign-in, replayable from Settings'
status: To Do
assignee: []
created_date: '2026-11-11 16:14'
labels:
  - frontend
  - ux
dependencies: []
references:
  - TASK-32
priority: medium
ordinal: 58000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The owner wants a short explainer of the whole app shown the first time a parent signs in, and a way to see it again. TASK-32 added in-context next-step tips (make a goal, approve, start practice, scoring) that can be hidden and reopened, but nothing introduces the app as a whole: what each parent area is for (children, goals, mix-ups, words and pictures, progress, how well others understand, settings), how kid mode works, and how to get back with the Grown-ups gate (three quick taps, TASK-45). Wording must come from the plain-language text dictionary (TASK-34).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The first time a user signs in, a short step-by-step intro covering the parent areas, kid mode and the Grown-ups gate opens before the children page; it can be skipped at any step
- [ ] #2 Finishing or skipping the intro is remembered per user on the server, so it does not reappear on another device or after sign-out
- [ ] #3 Settings has an option to show the intro again, which also turns the TASK-32 getting-started tips back on
- [ ] #4 The intro is usable on a phone (fits 375px wide, keyboard and screen-reader accessible, focus moves into it and back) and its text comes from the text dictionary in both term sets
- [ ] #5 Tests cover first sign-in shows it, skip and finish are remembered, and the Settings reset shows it again
<!-- AC:END -->
