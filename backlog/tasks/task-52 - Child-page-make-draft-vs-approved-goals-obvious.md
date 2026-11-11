---
id: TASK-52
title: 'Child page: make draft vs approved goals obvious'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-11 16:42'
updated_date: '2026-11-11 18:44'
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
- [ ] #1 Goals on the child page are grouped as waiting for review (drafts) and added to practice (approved)
- [ ] #2 Drafts are labelled as not practised yet, and the approve button reads as approving and adding to practice
- [ ] #3 The next-step prompt shows for a pending draft even when another goal is already approved
- [ ] #4 Wording via the text dictionary in both term sets; vitest covers the grouping and the later-draft prompt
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
<!-- SECTION:NOTES:END -->
