---
id: TASK-62
title: 'What did you hear panel: don''t vanish while the parent is reading'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:43'
updated_date: '2026-11-11 19:14'
labels:
  - frontend
  - kid-mode
  - ux
dependencies: []
priority: medium
ordinal: 70000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 12). After the first explained panel, the What did you hear panel disappears after 6 s (activities/shared.tsx SecondTap), often while the parent is watching the child. Done TASK-32.2 only made the first panel untimed.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The panel's timer pauses while it is touched or focused, and the timeout is long enough to read (owner to confirm the value)
- [x] #2 Skip details still closes it at once
- [x] #3 Vitest covers pause on touch and the timeout
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. shared.tsx SecondTap: SECOND_TAP_MS 6000 -> 12000. The countdown pauses while a pointer is down on the panel or focus is inside it; on release (pointerup/cancel/leave) or focus leaving, it restarts from the full timeout, so a parent who just touched it gets the whole read again. The timer bar pauses with it (animation-play-state) and restarts (keyed span). Skip and picks unchanged: they close at once.
2. activities.test.tsx: pause on pointerdown (held past the timeout, stays), restart after pointerup, pause on focus, full timeout without interaction, Skip closes at once while held.
3. kidmode.test.tsx: its 6000 ms advances use SECOND_TAP_MS.
4. SPEC 10 line on the panel timeout (no version bump, to avoid clashing with parallel tickets; coordinator to bump at merge).
5. make test, commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Timeout chosen (owner to confirm, AC 1): SECOND_TAP_MS 12 s, was 6. Why: the parent is watching the child, not the panel, so they glance down late and then read a title plus up to ~5 'Heard ...' labels; 6 s often ran out mid-read. 12 s doubles it while keeping the child's wait short when the parent ignores the panel (the next item waits on it). The pause covers longer reads, so the timeout need not be long.
Pause: a pointerdown on the panel or focus inside it pauses the countdown; when both end (pointerup/pointercancel on window, so a finger sliding off still releases; focus leaving the panel) it restarts from the full 12 s, not the remainder, since a touch means the parent is engaged and a remainder of a fraction of a second would close it under their finger. The timer bar freezes while paused (animation-play-state) and restarts full (keyed span). Skip and the choices close it at once, paused or not. Known edge: focus left on a panel button after a press that slid off keeps it paused until focus moves; Skip still works.
Files: activities/shared.tsx (SecondTap), styles.css (bar fallback 12000ms), activities.test.tsx (+4: 12 s default, pause on touch then full restart, pause on focus, Skip while held), kidmode.test.tsx (its 6000 ms advances use SECOND_TAP_MS), SPEC 10 (new Second-tap timeout bullet; the TASK-32.2 bullet no longer says 6 seconds). No SPEC version bump or changelog entry, to avoid clashing with parallel tickets: coordinator to add at merge. KidMode.tsx untouched.
Validation: ruff, 1460 pytest, tsc green via make test; vitest workers failed to start under machine load (load avg ~385), so vitest was rerun with fewer workers until every file ran: all 39 files, 0 failures. Not checked on a device.

Owner confirmed the timeout (relayed by the coordinator, verbatim): "12 seconds is fine for TASK-62". Merged main: SPEC changelog keeps every entry, TASK-62 is 1.67 (coordinator renumbers at merge). After the merge: tsc clean; vitest --maxWorkers=1 --testTimeout=60000 on activities.test.tsx, kidmode.test.tsx, styles.test.ts: 3 files, 265 tests passed, 0 errors.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The 'What did you hear?' panel (SecondTap, activities/shared.tsx) waits 12 s instead of 6 (owner confirmed) and pauses while a pointer is down on it or focus is inside it, restarting from the full 12 s on release; the timer bar freezes and refills with it. Skip and the choices still close it at once. SPEC 10 bullet and 1.67 changelog. Verified with vitest (4 new tests in activities.test.tsx: 12 s default, pause on touch then full restart, pause on focus, Skip while held; kidmode.test.tsx uses SECOND_TAP_MS), plus ruff, 1460 pytest and tsc before the merge, tsc and the touched vitest files (265 tests) after it. Not checked on a device.
<!-- SECTION:FINAL_SUMMARY:END -->
