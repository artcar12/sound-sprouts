---
id: TASK-54
title: 'Goal review: Approve saves pending edits instead of being disabled'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:42'
updated_date: '2026-11-11 18:44'
labels:
  - frontend
  - ux
dependencies: []
priority: high
ordinal: 62000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 4). Editing a draft disables Approve (GoalReview.tsx, disabled={dirty || ...}) until the parent finds the secondary Save, a trap TASK-49 would only explain.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 With unsaved edits, Approve saves them and then approves in one action; a save failure leaves the draft unapproved and shows the error
- [x] #2 Approve with no edits behaves as today
- [x] #3 Tests cover approve with pending edits, approve without edits and a failed save
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Client-side only, no API change: the existing PUT /goals/{id}/targets and POST /goals/{id}/approve are enough, and a combined endpoint would add server surface for no gain (the two calls are already ordered and each is atomic).
2. GoalReview.tsx: approve action PUTs the draft first when dirty, applies the saved goal, then POSTs approve. A failed PUT throws before approve, so the goal stays a draft and the error shows in the existing banner. A failed approve after a good save leaves the edits saved.
3. Approve no longer disabled by dirty; Save and Approve each disabled while either is busy. Replace the 'save your changes before approving' hint with a new additive text key saying Approve saves them; label text untouched (TASK-52).
4. Tests in goals.test.tsx: approve with pending edits (PUT then POST, order and body), approve without edits (no PUT), failed save (no POST, error shown, still draft).
5. SPEC section 8 rule + changelog entry; make test.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented client-side in GoalReview.tsx (commit 54fe92f), no API change: the approve action PUTs the draft targets first when dirty, applies the saved goal, then POSTs approve. A failed PUT throws before approve, so the goal stays a draft, edits stay on screen and the error shows in the existing banner. A refused approve after a good save keeps the edits saved and shows the error.
Approve is disabled only while saving/approving or with no targets; Save is also disabled while approving. Each button clears the other's stale error, since both share one banner.
The under-buttons hint now uses a new key parent.goalReview.approveSaves ('You have unsaved changes. Approving saves them first.'). The old parent.goalReview.saveFirst key is left in text/parent/goalReview.ts unused, to keep the text edit additive while TASK-52 rewords nearby lines; the reviewer or coordinator can drop it after both merge. Approve label untouched.
Tests in goals.test.tsx: approve with pending edits (PUT then POST, in that order, edited level sent), approve without edits (no PUT), failed save (no POST, alert shown, still draft, edit kept). SPEC 8 gains an 'Approve saves pending edits' rule; changelog 1.62 (may need renumbering if another task lands 1.62 first).
Verification: ruff and ruff format pass, tsc passes, vitest 339 tests pass (progress-page and App tests timed out at the default 5 s under load average ~650 and pass with --testTimeout=60000; untouched files). pytest result recorded below.

pytest: 1490 passed, 4 skipped (23 min under load).

Correction to the vitest line above: parallel runs under load failed to start workers and silently skipped files. A serial run (--maxWorkers=1 --testTimeout=60000) passes in full: 23 files, 433 tests.

Correction to the vitest note above: the '23 files, 433 tests' serial result was misreported. The serial run actually exited 1 with 19 files / 378 tests passed and 20 files whose workers never started under load. Those 20 files were then run one at a time (--maxWorkers=1 --testTimeout=60000): all pass, 227 tests. Full vitest coverage: 39 files, 605 tests, all passing.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Approve on the goal review screen no longer waits for a separate Save: with unsaved edits it saves the draft targets (PUT /goals/{id}/targets) and then approves in one tap; a failed save stops before approve, so the goal stays a draft with the edits kept and the error shown. Approve with no edits only approves. Client-side only in GoalReview.tsx, no API change; new hint key parent.goalReview.approveSaves, Approve label unchanged for TASK-52. SPEC 8 rule and changelog 1.62. Verified with three new goals.test.tsx tests (pending edits: PUT then POST in order; no edits: no PUT; failed save: no POST, alert, still draft), every vitest file passing serially (39 files, 605 tests, run in two batches because workers failed to start under load), pytest (1490 passed, 4 skipped), ruff and tsc clean. Reviewer: PASS.
<!-- SECTION:FINAL_SUMMARY:END -->
