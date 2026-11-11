---
id: TASK-52
title: 'Child page: make draft vs approved goals obvious'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:42'
updated_date: '2026-11-11 19:36'
labels:
  - frontend
  - ux
dependencies: []
priority: high
ordinal: 60000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 2). Parents can't tell a draft goal from one in practice: both sit in one list with same-size pills, and the next-step banner disappears once any goal is approved, so a later draft goes unnoticed (the owner hit this on 2026-11-11). Builds on TASK-32.1.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Goals on the child page are grouped as waiting for review (drafts) and added to practice (approved)
- [x] #2 Drafts are labelled as not practised yet, and the approve button reads as approving and adding to practice
- [x] #3 The next-step prompt shows for a pending draft even when another goal is already approved
- [x] #4 Wording via the text dictionary in both term sets; vitest covers the grouping and the later-draft prompt
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. GoalsSection (ChildPage.tsx): split live goals into two labelled groups, Waiting for your review (drafts, each marked not practised yet, with a hint) and Added to practice (approved); old goals stay behind the Show old goals toggle as their own group. Empty groups are hidden; No goals yet stays when there are none.
2. nextStep: show the check-and-approve prompt for the newest draft whenever a draft exists, even with an approved goal; make-goal only while there is neither. Start practice stays primary once a goal is approved.
3. GoalReview approve button text only: Approve and add to practice (no logic change, TASK-54 owns that). Walkthrough approve tip names the new button.
4. Wording as new keys in text/parent/childPage.ts (terms-neutral, so the same in both term sets); goalReview.approve value changed. Minimal CSS for the groups.
5. Vitest: grouping (plain and clinical terms), later-draft prompt with an approved goal, Start practice primary then; update tests that click the Approve button by name.
6. SPEC: section 6 walkthrough line, child page goals wording, changelog 1.62. make test.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented: GoalsSection groups drafts (Waiting for your review, each marked not practised yet, with a hint) apart from approved goals (Added to practice); old goals are a third group behind the toggle; empty groups hidden. Drafts get a dashed left edge, approved a solid ok-colored one (shape as well as hue). nextStep shows the approve-draft prompt whenever a draft exists, also beside an approved goal; Start practice stays primary once a goal is approved. GoalReview approve button text only: Approve and add to practice (walkthrough tip updated to match); tests clicking it by name updated. New wording is terms-neutral (childPage.ts), so it is the same in both term sets; goal-groups.test.tsx runs under everyday words and clinical terms. SPEC 1.62. Merge note: TASK-54 tests that find the approve button by name "Approve" need the new name.

Verification: ruff clean, pytest 1460 passed, tsc clean. Vitest under heavy parallel load: serial run 38/39 files passed (children.test.tsx flaky failure, intelligibility.test.tsx worker failed to start); rerun of both passed (34 tests). Earlier parallel runs only failed on worker-start timeouts.

Review fix: new wording uses US spelling (not practiced yet, Drafts are not practiced yet; key renamed parent.childPage.notPracticedYet), plus the touched walkthrough tip and ChildPage comments; the rest of the dictionary is TASK-79. Merged main: SPEC conflicts resolved keeping every entry (TASK-52 changelog is 1.67, version 1.67; walkthrough clause applied to main's display_settings line; TASK-52 bullet after TASK-54's). TASK-54's goal review tests on main now find the button as Approve and add to practice. TASK-65's hub layout merged cleanly with the grouped goals section. After merge: tsc clean; vitest --maxWorkers=1 --testTimeout=60000 on goal-groups, walkthrough, goals, sound-models, terms, children, text and styles tests: 8 files, 298 tests passed, no errors.

Second merge of main (TASK-56, 61, 66, 69 landed meanwhile): SPEC version and changelog conflict only; TASK-52 changelog renumbered to 1.71. tsc clean; vitest --maxWorkers=1 on goal-groups, walkthrough, goals, sound-models, terms, text and styles tests: 7 files, 283 tests passed, no errors.

Third merge of main (TASK-57, 59, 62, 63): ChildPage conflict with TASK-63's setup link resolved keeping both: the head shows the TASK-63 setup step while practice can't run, but a draft beside an approved goal keeps Start practice there while the next-step panel still prompts for the draft. SPEC changelog renumbered to 1.75. tsc clean; vitest --maxWorkers=1 on goal-groups, walkthrough, goals, sound-models, terms, child-hub, practice-ready, text and styles tests: 9 files, 300 tests passed, no errors.

Fourth merge of main (TASK-53, 58, 67 landed meanwhile): SPEC only (version, TASK-67 bullet kept beside TASK-52's, changelog); TASK-52 entry renumbered to 1.77. tsc clean; vitest --maxWorkers=1 on goal-groups, walkthrough, goals, sound-models, terms, child-hub, practice-ready, unsaved, leave-guard, text and styles tests: 11 files, 319 tests passed, no errors.

Fifth merge of main (TASK-55, 64): SPEC changelog only; TASK-52 entry renumbered to 1.78. tsc clean; the same 11 vitest files: 322 tests passed, no errors.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The child page's goals panel now groups drafts under Waiting for your review (each marked not practiced yet, with a line explaining drafts are not practiced until approved) apart from approved goals under Added to practice, with old goals as a third group behind the toggle and empty groups hidden; drafts carry a dashed edge, approved goals a solid one. The next-step prompt to check and approve the newest draft shows whenever a draft exists, also beside an approved goal, so a later draft is not missed; Start practice stays the head's action once a goal is approved (the TASK-63 setup link applies otherwise). The goal review's approve button reads Approve and add to practice (text only). Wording is terms-neutral dictionary keys, the same in both term sets. SPEC 1.78. Verified with goal-groups.test.tsx (grouping under everyday words and clinical terms, empty groups, old goals toggle) and walkthrough.test.tsx (later-draft prompt beside an approved goal), plus ruff and pytest (1460 passed) before merging main, and tsc and the touched vitest files after the final merge (322 passed).
<!-- SECTION:FINAL_SUMMARY:END -->
