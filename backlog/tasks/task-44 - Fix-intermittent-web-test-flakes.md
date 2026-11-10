---
id: TASK-44
title: Fix intermittent web test flakes
status: Done
assignee:
  - '@arthur-carroll'
created_date: '2026-11-09 02:26'
updated_date: '2026-11-10 15:17'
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
- [x] #1 children.test.tsx passes 20 consecutive full make test runs (or 20 runs under CPU load) with no failures
- [x] #2 confusion-analysis.test.tsx waits for the boxes to be stable and passes 20 consecutive runs
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Read children.test.tsx and confusion-analysis.test.tsx and their components. 2. Reproduce flakes under CPU load. 3. Fix async assertion races in both test files; only touch components if a test exposes a real component race. 4. Run 20 consecutive vitest passes under load. 5. Run full make test twice. 6. Commit with TASK-44 prefix.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Originating tasks: TASK-9, 10, 11, 12, 14, 17, 18 reviews (children.test.tsx), TASK-20 review finding 4, TASK-34.1, TASK-35.1 and TASK-32.1 builder notes.

Fixed async settling in web/src/parent/children.test.tsx (settings-source text, listening/clear/retype/inverted-range field values) and web/src/parent/confusion-analysis.test.tsx (checkbox stable state, run-button busy state). No component changes were needed; races were test-only. 20-run loop under 4 yes CPU-load processes passed 20/20. Full make test passed twice (1439 pytest + tsc + 600 vitest each). Commit 65efaf1.

Final repo state includes task-status update in commit c5883bd.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Fixed intermittent web test flakes by awaiting React state after fireEvent interactions in children.test.tsx and confusion-analysis.test.tsx; verified with 20 loaded runs and two full make test passes.
<!-- SECTION:FINAL_SUMMARY:END -->
