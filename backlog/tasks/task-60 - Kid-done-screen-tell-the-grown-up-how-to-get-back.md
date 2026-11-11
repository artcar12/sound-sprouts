---
id: TASK-60
title: 'Kid done screen: tell the grown-up how to get back'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:43'
updated_date: '2026-11-11 19:04'
labels:
  - frontend
  - kid-mode
  - ux
dependencies: []
priority: medium
ordinal: 68000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 10). After a session the child sees Finish, which returns to the kid start screen; the session summary and suggestions sit behind the Grown-ups gate, which the done screen doesn't mention.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The done screen shows a quiet grown-up line saying how to open the parent area (three taps on the corner, TASK-45)
- [x] #2 Finish is relabelled to say where it goes (e.g. back to the play screen)
- [x] #3 Wording via the text dictionary; vitest covers the done screen text
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. text/common.ts: kid.done.finish becomes "Back to the start" (the kid start screen with Let's play), add kid.done.grownUps: a quiet line telling the grown-up to tap Grown-ups in the corner three times for how it went.
2. KidMode.tsx done screen: render that line as a small muted <p className="hint end-hint"> under the Finish button; no other KidMode change.
3. kidmode.test.tsx: update the Finish button lookups to the new label; add a test that the done screen shows the grown-up line and the relabelled button, and that the button returns to the start screen.
4. make test (Node 24), commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented (8336e5f): kid.done.finish is now "Back to the start" (it returns to the kid start screen with Let's play). New key kid.done.grownUps: "Grown-ups: tap “Grown-ups” in the corner three times to see how it went.", rendered as <p className="hint end-hint"> under the button. Only the done-screen markup changed in KidMode.tsx. styles.css adds .end-hint (0.9rem, 32ch, centered; color from the shared .hint muted). styles.test.ts classifies end-hint and hint as parent-facing (the line is for the grown-up, like gate-hint) and the comment lists it. kidmode.test.tsx: the session-flow test asserts the grown-up line, no Finish button, and Back to the start returning to Let's play; the other Finish lookups use the new label.

Tests: ruff clean, 1460 pytest passed, tsc clean, vitest 602 passed in 39 files (run serially with --testTimeout=30000 --no-file-parallelism; parallel runs under the machine's load hit worker-start and 5 s chart timeouts in progress-page and the known children.test flake, none related). The worktree's web/node_modules is a symlink to main's (same lockfile), untracked. Not checked on a phone. No SPEC section describes the done screen text, so SPEC is unchanged.

Review PASS. Reviewer nit applied: SPEC 10 now describes the end screen's Back to the start button and the grown-up line (no version bump or changelog entry, to avoid colliding with the parallel tasks' SPEC edits).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The kid done screen now tells the grown-up how to reach the parent area: a quiet muted line under the button says to tap Grown-ups in the corner three times to see how it went (kid.done.grownUps, .end-hint, classified parent-facing in styles.test), and Finish is relabelled Back to the start. SPEC 10 mentions both. Verified by kidmode.test.tsx (the line shows, no Finish button, Back to the start returns to Let's play) and make test: ruff clean, 1460 pytest, tsc clean, 602 vitest in 39 files (run serially under machine load). Not checked on a phone.
<!-- SECTION:FINAL_SUMMARY:END -->
