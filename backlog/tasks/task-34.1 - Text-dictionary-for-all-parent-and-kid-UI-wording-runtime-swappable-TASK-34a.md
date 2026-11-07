---
id: TASK-34.1
title: >-
  Text dictionary for all parent and kid UI wording, runtime-swappable
  (TASK-34a)
status: Done
assignee:
  - '@claude'
created_date: '2026-11-07 01:16'
updated_date: '2026-11-07 01:49'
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
- [x] #1 Every user-facing string in parent mode and kid mode comes from the dictionary (typed modules under web/src/text, as in the TASK-34 plan); none are left inline in components or in local label maps
- [x] #2 The wording shown is unchanged from before the move; existing tests pass without text changes
- [x] #3 The active dictionary is swappable at runtime through React context: a test swaps sets and sees every consumer re-render without a reload
- [x] #4 The dictionary has a terms-neutral common part and plain and clinical term sets; interpolation and plurals work as the plan describes
- [x] #5 A test fails if a dictionary key used in the UI is missing from either the plain or clinical set (also: the two sets have the same keys, no empty values, placeholders match)
- [x] #6 Kid feedback lines in the dictionary are still checked against FEEDBACK_BANNED
- [x] #7 SPEC.md describes the dictionary and the terms toggle, with a changelog entry
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Implements TASK-34 plan items 1 and 5 as approved.
1. web/src/text: index.tsx (t, tRich, tList, TextProvider, useText, makeText, bundles), common.ts (+ text/parent/*.ts per big screen, spread in), plain.ts, clinical.ts (TermSet type = plain's keys).
2. Shared helpers take t: formatAge, bandLabel, targetTitle, errorChoices, feedbackFor, levelOptionLabel; label maps (KIND_LABEL, LEVEL_LABEL, POSITION_TEXT/LABEL, ACTIVITY_NAME, error types, praise lines) become term.* / kid.feedback.* keys.
3. Move every parent and kid string, wording unchanged (big parent screens in parallel by subagents, reviewed).
4. text.test.tsx: key scan with template families, equal term key sets, no empties, matching placeholders, plurals, rich text, FEEDBACK_BANNED over dictionary, runtime swap through the provider.
5. SPEC 3.1 + changelog 1.19; make types, make test.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions: index is index.tsx (JSX for tRich slots, TextProvider). Dictionary is flat dot-path keys, so {...common, ...sets[terms]} is a plain spread. common.ts spreads per-screen parts from text/parent/*.ts (ChildPage, ChildForm, GoalReview, GoalFromLists, GoalFromText, WordsPage, PrivacyPage); a test fails on a key defined in two parts. clinical.ts is typed TermSet = exactly plain's keys and shapes, so tsc fails on drift. Term set holds: levels, kinds, positions (label and short 'where' forms), sound-level 'how', activity names, distortion/other error types, norm lines and age-norm flag sentences. Template families the key scan expands: term.level/kind/position/where/how/activity/flag and activity.score; anything else passed to t() fails the guard. Helpers outside React take t: formatAge(t, ..), bandLabel(t, ..), targetTitle(t, ..), errorChoices(t, ..), feedbackFor(tList, ..), levelOptionLabel(t, ..); allFeedback() defaults to the plain set so its existing test is unchanged. api/hooks.ts error fallbacks use defaultText (plain set) outside React, same channel as server detail text, covered by TASK-34.4. TextProvider sits outermost in App with terms='plain' and a TODO(TASK-34.2) to pass useDisplaySettings().terms. Fill renders null/undefined placeholders as '' like JSX did. Left inline on purpose: data values, raw enum ids shown today (goal status, visual_complexity, from/to level ids), pure punctuation separators between data, server text. 408 keys (375 common, 33 per term set); big parent screens moved by three parallel subagents, reviewed. Validation: make types no diff; make test green (ruff, 832 pytest, tsc, 115 vitest incl. 13 new in text/text.test.tsx). One make test run had a timing flake in children.test.tsx ('custom once you save'), not reproducible in 3 isolated runs or the next full run; wording verified unchanged.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
All parent- and kid-mode wording now comes from a typed dictionary in web/src/text (common part plus plain and clinical term sets, same wording today), swapped at runtime through TextProvider/useText. Label maps in reference.ts, describe.tsx, KidMode.tsx, errorTypes.ts and feedback.ts folded in. text.test.tsx scans the source for every key and checks equal term key sets, empties, placeholders, plurals, rich text, FEEDBACK_BANNED over the dictionary and the runtime swap. SPEC 3.1 and changelog 1.19. Existing tests pass unchanged; make test and make types green.
<!-- SECTION:FINAL_SUMMARY:END -->
