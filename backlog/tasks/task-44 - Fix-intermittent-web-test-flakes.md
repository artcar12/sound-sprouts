---
id: TASK-44
title: Fix intermittent web test flakes
status: To Do
assignee: []
created_date: '2026-11-09 02:26'
labels:
  - follow-up
dependencies: []
priority: low
ordinal: 52000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The vitest suite flakes under make test load and can fail a release gate spuriously. Seen in reviews of TASK-9 to TASK-22:
1. web/src/parent/children.test.tsx (child form): different tests fail on different runs: "lets a number field be cleared and retyped" (expected 10 to be empty), "shows the settings source and switches to custom when a setting is edited", "edits the listening words per slot (TASK-11)" (undefined listening_items), "refuses an inverted range or an empty field instead of saving", "custom once you save". Always passes alone. The test at :62 asserts synchronously after fireEvent.change; probably missing findBy/waitFor under load.
2. web/src/parent/confusion-analysis.test.tsx:148-164 (sends the ticked patterns and opens the draft for review): after clicking the second checkbox the MAKE call still carried both process ids, so the click landed before state settled. Passed on rerun (TASK-20 review round 1 finding 4).
Style test race in web/src/parent/style.test.tsx was already fixed in TASK-35.2.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 children.test.tsx passes 20 consecutive full make test runs (or 20 runs under CPU load) with no failures
- [ ] #2 confusion-analysis.test.tsx waits for the boxes to be stable and passes 20 consecutive runs
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Originating tasks: TASK-9, 10, 11, 12, 14, 17, 18 reviews (children.test.tsx), TASK-20 review finding 4, TASK-34.1, TASK-35.1 and TASK-32.1 builder notes.
<!-- SECTION:NOTES:END -->
