---
id: TASK-64
title: >-
  Mix-up patterns: show the evidence behind each pattern and explain the
  preselection
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:51'
updated_date: '2026-11-11 19:13'
labels:
  - frontend
  - ux
dependencies: []
priority: medium
ordinal: 72000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 14). Each pattern in the analysis shows a name and a count but not which logged words support it, three are preticked without saying why, and an entry can fit more than one pattern. Complements TASK-48 and TASK-56 (other states of the same panel).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Each pattern lists two or three of the meant/heard pairs it explains
- [x] #2 The panel says why patterns are preticked and that an entry can fit more than one pattern
- [x] #3 The make-goal button says the parent will check the draft first
- [x] #4 Wording via the text dictionary; vitest covers examples per pattern and the preselection note
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. No API change: each ProcessCount already has entry_ids and each label has meant/heard; pick up to 3 labels per pattern (in entry_ids order, falling back to labels naming the process) in AnalysisResult.
2. Show them under each pattern row as a hint line 'For example: “cookie” sounded like “tootie”, ...' (new text keys parent.confusion.analysis.examples / examplePair).
3. Add a preselection note under the pick hint: how many top practisable patterns start ticked (plural key, only when any are) and that one mix-up can fit more than one pattern.
4. Relabel the make-goal button so it says the parent checks the draft first (makeGoal value changes; update existing tests that find it by name).
5. Vitest: examples per pattern (cap 3), preselection note; SPEC 12 Screen bullet + changelog entry; make test.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented without an API change: AnalysisResult shows 'For example: “car” sounded like “tar”, ...' under each pattern (up to 3 pairs, from ProcessCount.entry_ids in order, falling back to labels whose process_ids name the pattern). New hint under the pick hint: 'The top N patterns a goal can practise start ticked.' (plural key; left out when nothing is preticked) plus 'One mix-up can fit more than one pattern, so it may count under each.' The existing makeGoal key's value now reads 'Make a draft goal (you check it first)' (changed in place rather than adding a key, so no dead key; existing tests that find the button by name updated). SPEC 12 Screen bullet + changelog 1.62. Note for merge: other branches' tests that look up 'Make a goal from these' by name will need the new label. Tests: ruff ok, pytest 1460 passed, tsc ok; vitest all 39 files pass (full run had pool worker-start timeouts under load; reran single-worker, then the 2 files that failed to start, all green).

Review passed after the US-spelling fix (practise -> practice, 0ab0574). Merged main (TASK-47/48/50/54/65): only SPEC conflicted; kept TASK-48's all-skipped state and Screen wording plus this task's additions, changelog entry renumbered 1.67, version line 1.67. After merge: tsc ok; confusion-analysis and text vitests 32 passed, no Errors (--maxWorkers=1).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Each mix-up pattern in the confusion log analysis now lists up to three of the meant/heard pairs it explains (from the pattern's counted entry_ids, else the labels naming it), the panel says why the top patterns a goal can practice start ticked and that one mix-up can fit more than one pattern, and the make-goal button reads 'Make a draft goal (you check it first)'. Frontend only (no API change); wording in the text dictionary; SPEC 12 and changelog 1.67. Verified with vitest (new tests for examples per pattern incl. the cap and fallback, the preselection note with and without preticked patterns, the button label), tsc, and a full make test before the merge (ruff, pytest 1460, all 39 vitest files).
<!-- SECTION:FINAL_SUMMARY:END -->
