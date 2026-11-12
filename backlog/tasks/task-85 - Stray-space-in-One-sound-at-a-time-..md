---
id: TASK-85
title: Stray space in 'One sound at a time .'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 19:05'
updated_date: '2026-11-12 02:15'
labels:
  - frontend
  - ux
dependencies: []
references:
  - .agent-runs/REVIEW-ux2-synthesis.md
priority: high
ordinal: 93000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review round 2 synthesis 2026-11-11 (.agent-runs/REVIEW-ux2-synthesis.md, item 3), from screenshots 05, 06, 07. RefLabel in web/src/ui.tsx renders a space before ReviewBadge even when no badge shows.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The space is rendered only together with the badge
- [x] #2 A test covers the label with and without a badge
- [x] #3 Tests cover the change; make test passes
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Add a spaced prop to ReviewBadge that renders the leading space inside its own show condition.
2. RefLabel uses <ReviewBadge spaced /> instead of a literal space before the badge.
3. Tests in review-labels.test.tsx: the goal-from-lists Approach line with the badge hidden (no space before the period) and shown (one space before Unreviewed).
4. SPEC changelog entry; run tsc, ruff, vitest, make test.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
ReviewBadge takes a spaced prop that renders the leading space inside its own show condition; RefLabel uses it instead of a literal space, so a hidden badge leaves no space before following punctuation (Approach: One sound at a time. It can practise...). Badge not spaced by default, so other ReviewBadge callers are unchanged. FlagView has the same literal-space pattern but it sits at the end of a block, where the trailing space is invisible, so it was left alone. Tests: two cases in web/src/parent/review-labels.test.tsx on the goal-from-lists Approach line, badge hidden and shown. SPEC 1.83. Checks: ruff check/format, tsc, vitest (review-labels, goals, children) green; a full make test was killed partway through pytest under load from parallel sessions (lint and the pytest part it reached had passed), so it was not completed.

Correction: the full make test did finish (17 min). ruff and pytest (1482) passed, vitest 49 files / 835 tests passed, but 2 files (text.test.tsx, kid/gate.test.tsx) failed to start with a worker timeout under load; rerun on their own, both pass (34 tests).

Review round 1: TargetName (web/src/parent/describe.tsx) had the same literal space before ReviewBadge, so the approach-change preview's kept list read 'k sound : stays at ...' with badges hidden; now uses ReviewBadge spaced. Merged the spaced JSDoc into ReviewBadge's existing block. Two tests in children.test.tsx on the kept-target line (badge hidden: no space before the colon; shown: one space before Unreviewed); the hidden case fails with the old describe.tsx. children, review-labels, goals, child-hub, progress vitest and tsc green (one unrelated child-form settings test flaked once under load, passed on rerun).

After merging main (TASK-83/84/86/88/89/90): tsc clean; vitest src/parent, src/text and confirm-button.test.tsx 28 files / 332 tests, no Errors line. SPEC entry renumbered to 1.89.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
A reference or target name followed by a hidden review badge no longer leaves a stray space before the next punctuation ("One sound at a time.", "k sound:"). ReviewBadge takes a spaced prop that renders its leading space inside its own show condition; RefLabel (ui.tsx) and TargetName (parent/describe.tsx) use it instead of a literal space. Other ReviewBadge callers are unchanged. Verified with new tests in review-labels.test.tsx (goal-from-lists Approach line) and children.test.tsx (approach-change kept-target line), each with the badge hidden and shown; the hidden-badge test fails on the old code. Full make test earlier: ruff, pytest 1482, vitest 835 (two load-timeout files passed on rerun); after merging main, tsc and src/parent + src/text vitest (332) green. SPEC 1.89.
<!-- SECTION:FINAL_SUMMARY:END -->
