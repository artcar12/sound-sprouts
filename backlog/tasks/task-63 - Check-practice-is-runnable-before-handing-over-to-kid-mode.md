---
id: TASK-63
title: Check practice is runnable before handing over to kid mode
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:50'
updated_date: '2026-11-11 19:16'
labels:
  - frontend
  - ux
dependencies: []
priority: high
ordinal: 71000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 13). Start practice is always shown on the child page (ChildPage.tsx). With no approved goal, or approved targets missing a recording or picture they need, the parent hands over the phone and the child hits 'Nothing to practise yet', and the only way out is the Grown-ups gate. Builds on TASK-30 and TASK-32.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 When practice can't run, the child page's primary action names the missing setup step (review a draft, add a recording, add a picture) and links to it instead of Start practice
- [x] #2 The server stays the authority: if kid mode still finds nothing to practise, it offers a grown-up path straight to the section that needs fixing
- [x] #3 Wording via the text dictionary in both term sets; tests cover no approved goal, missing recording and the ready state
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Server: GET /api/children/{child_id}/practice-check, a read-only dry run of the same scheduler plan Start uses (no commit, no session closed): {ready, skipped} with the planner's coded skips. make types.
2. Web helper (web/src/practiceReady.ts): from the goals' next step and the check, pick the setup step that blocks practice: make a goal / review the draft (no active targets), add a recording (needs_recording, recordPath), add a picture (no_picturable_words, no_pair_pictures -> Words & pictures); null when ready, unknown, or not loaded.
3. ChildPage: the page-head action becomes that step's link (primary) instead of Start practice; Start practice stays primary when ready. Check reloads with targets.
4. KidMode empty screen: a 'Grown-ups: fix this' button opens the gate and, on pass, goes straight to the fixing section (child page for goals) instead of the menu.
5. Dictionary keys (additive) in parent childPage text and common kid keys; pytest for the check (no goal, missing recording, ready, no side effects); vitest for the child page (no goal, draft, missing recording, missing picture, ready) and kid empty-screen fix path.
6. SPEC (sessions + child page) with changelog entry; make test.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Server: GET /api/children/{child_id}/practice-check (checkPractice, app/api/sessions.py) runs practice_state + the approach scheduler's plan_session without assigning or committing anything; returns {ready, skipped} with the planner's coded skips. It does not close open sessions or refresh age defaults first, so it can differ from Start in edge cases; Start stays the authority (its 409 still lists reasons). make types regenerated schema.d.ts.
Web: web/src/practiceReady.ts maps skips to a SetupStep (no_active_targets -> make a goal; needs_recording with a sound -> recordPath; no_picturable_words/no_pair_pictures -> /parent/words, whose first section is Missing pictures). Goals' next step (TASK-32) wins on the child page so a draft goes to its review. Unknown codes (approach_skips_kind, attempt_goal_used, pattern with no sound to record), a failed or pending check -> Start practice as before.
ChildPage: page-head action is the step link (primary) instead of Start practice; Start practice is primary otherwise (it was secondary while the next-step panel showed). The check reloads with the targets. KidMode: empty screen gains 'Grown-ups: fix this', which opens the full gate (taps then sum) and on pass leaves to the fix place (child page for goals) instead of the menu. Text keys added: parent.childPage.setup.{makeGoal,approveDraft,addRecording,addPicture}, kid.empty.fix (common, so both term sets).
Tests: tests/api/test_practice_check.py (no goal, missing recording, ready + nothing stored, other household 404); web/src/practice-ready.test.tsx (child page: no goal, missing recording, missing pictures, no active target with an approved goal, ready, unknown reason; kid: recording fix path, goal fix path, gate Back stays); walkthrough.test.tsx updated for the head action. SPEC 10 'Before handing over', 1.62.

Committed bf5c306. Verification: ruff clean, pytest 1466 passed, tsc clean; vitest: every file passed across runs (the machine was overloaded, so full runs hit worker-start timeouts, not test failures); text.test needed literal keys, so ChildPage uses a setupLabel switch instead of a template key.

Merged main (36bbe10): conflicts in SPEC (entry renumbered 1.67 after main's 1.62-1.66, version line 1.67) and ChildPage (kept the check next to TASK-65's QuickActions). make types clean, tsc clean; vitest --maxWorkers=1 --testTimeout=60000 on practice-ready, walkthrough, kidmode, text, children, child-hub: 6 files, 92 tests passed, no errors; pytest test_practice_check + test_sessions: 26 passed. Reviewer verdict: PASS.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Parents can no longer hand over the phone when practice can't run. A read-only GET /api/children/{id}/practice-check dry-runs the scheduler plan (nothing stored) and returns {ready, skipped}; the child page's primary action then names the blocking step (make a goal, check the draft goal, add a recording, add pictures) and links to it instead of Start practice. Start stays the authority: kid mode's 'Nothing to practise yet' gains 'Grown-ups: fix this', which leads through the full parent gate straight to the fixing place. Wording is dictionary keys shared by both term sets. Verified with tests/api/test_practice_check.py (no goal, missing recording, ready with nothing stored, cross-household 404), web/src/practice-ready.test.tsx (9: child page no goal, missing recording, missing pictures, no active target, ready, unknown reason; kid fix paths and gate Back) and the updated walkthrough tests; full pytest, ruff and tsc green; SPEC 10 and changelog updated.
<!-- SECTION:FINAL_SUMMARY:END -->
