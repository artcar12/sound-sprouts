---
id: TASK-67
title: 'Protect unsaved edits: leave guard and undo on remove'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:52'
updated_date: '2026-11-11 19:27'
labels:
  - frontend
  - ux
dependencies: []
priority: medium
ordinal: 75000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 17). Draft goal edits, pasted SLP goals and the child form are lost on navigation (including the picture and recording links on the goal review page), and removing a target has no undo. TASK-54 reduces the risk on goal review but not elsewhere.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Leaving a page with unsaved edits (goal review, paste SLP goals, child form) asks first, both for in-app navigation and a browser close or reload
- [x] #2 Removing a target from a draft can be undone for a few seconds
- [x] #3 Detours from goal review (add a picture or recording) offer a way back to the goal
- [x] #4 Tests cover the leave guard, undo and the return path
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. router.tsx: a leave-guard registry plus useLeaveGuard(dirty) hook. navigate() asks (window.confirm, shared wording) when any mounted page is dirty; navigate(to, { force: true }) skips it for the page's own save/send/regenerate. Back/forward: history entries get an index in history.state; a popstate listener registered at module load (before the router's subscriber) asks and, on cancel, history.go(delta) back and stops the event. A beforeunload listener while dirty covers close/reload and plain <a> links.
2. One-line hookups: GoalReview (existing draft dirty flag), GoalFromText (pasted or edited text differs from what it started with), ChildForm (any field differs from the saved child or the empty add form). Their own save/send navigations pass force.
3. GoalReview undo: Remove keeps the removed entry and its index; a status banner with Undo puts it back in place (restoring the dirty flag) for 8 seconds. Localized to remove() and one banner.
4. Return path: GoalReview's picture and recording links carry ?goal=<id> (numeric id only, SPEC 18); WordsPage shows a Back to the goal link when it is set and keeps it across its search replace.
5. Text: additive keys (common.leaveGuard, goalReview undo keys, wordsPage back key).
6. Tests: router guard unit tests (navigate, Link, force, beforeunload, popstate), goal review leave guard and undo, paste and child form guard, return path. Test setup stubs window.confirm to true by default.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented. Guard: router.tsx useLeaveGuard(dirty) registry; navigate() asks via window.confirm (common.leaveGuard), force skips it for a page's own save/send/regenerate, replace never asks; module-level popstate listener (registered before the router subscribes) asks on back/forward and undoes a refused move with history.go(delta) using an ssIdx index in history.state; beforeunload while dirty. Hookups: GoalReview (draft dirty), GoalFromText (pasted text differs from the start, or checked text edited), ChildForm (any field differs from the saved child / empty add form). Undo: Remove shows a status banner with Undo for UNDO_MS (8 s), reinserting at the old index and restoring the earlier dirty flag (an edit after the remove keeps it dirty). Return path: GoalReview picture and recording links carry ?goal=<id>; WordsPage shows Back to the goal and keeps the param across its search. Test setup stubs window.confirm to true. Tests: src/leave-guard.test.tsx (router), src/parent/unsaved.test.tsx (pages, undo, return path); two sound-models assertions updated for &goal=11. make test: ruff, pytest 1460, tsc pass; vitest 41 files / 619 tests pass (run with --maxWorkers=1, since workers failed to start under machine load in the default run).
Open points for review: native confirm dialog rather than an in-app one (needed for back/forward and close); an undone target card remounts, so words unticked before the remove cannot be re-ticked on that card until reload; sign-out and session expiry are not guarded; replace navigations (kid gate, privacy reset) never ask.

Review round 1 fixes: merged local main (clean). Undo now restores a target exactly: each draft entry keeps the target's full word list as loaded (allWords) and TargetCard derives its unticked words from props instead of local state, so a card put back by Undo shows its unticked words and they can be ticked again; two tests added. SPEC 1.67: rule Unsaved edits are protected (8), pointer in 7, changelog entry. tsc clean; vitest 13 files / 155 tests pass with --maxWorkers=1 --testTimeout=60000, no Errors line. Unsaved-guard test now waits for the TASK-54 unsaved hint to go instead of Approve becoming enabled.

Finalize: merged local main (SPEC conflict resolved, TASK-67 changelog entry now 1.72, Version 1.72). tsc clean; vitest --maxWorkers=1 --testTimeout=60000 on 13 touched and router-dependent files: 155 tests pass, no Errors line.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Unsaved edits are protected. A reusable useLeaveGuard(dirty) hook in web/src/router.tsx asks before in-app navigation, restores history when back/forward is refused, and triggers the browser prompt on close or reload; a page's own save, send or regenerate passes force. Goal review, paste SLP goals and the child form hook in with one line. Removing a target on goal review shows Undo for 8 seconds and restores the target exactly, unticked words included (each draft entry keeps its full word list; the card derives unticked words from props). Picture and recording links from goal review carry ?goal=<id> and Words & pictures shows Back to the goal, kept while searching. SPEC rule in 8 (pointer in 7), changelog 1.72. Verified with src/leave-guard.test.tsx (navigate, Link, force, beforeunload, popstate) and src/parent/unsaved.test.tsx (page guards, undo incl. unticked words and expiry, return path), plus tsc and the touched vitest files (155 tests). Known limits: native confirm dialog; sign-out and replace navigations do not ask.
<!-- SECTION:FINAL_SUMMARY:END -->
