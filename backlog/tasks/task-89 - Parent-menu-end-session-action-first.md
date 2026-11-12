---
id: TASK-89
title: 'Parent menu: end-session action first'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 19:06'
updated_date: '2026-11-12 01:52'
labels:
  - frontend
  - ux
dependencies:
  - TASK-70
references:
  - .agent-runs/REVIEW-ux2-synthesis.md
priority: high
ordinal: 97000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review round 2 synthesis 2026-11-11 (.agent-runs/REVIEW-ux2-synthesis.md, item 7), from screenshots 30. In the kid-mode parent menu the solid button is 'Keep practicing' (the dismiss); 'End the session now' and 'Back to the parent area' are outlines and their difference is unclear. File: kid/KidMode.tsx menu. Extends TASK-70.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Ending the session is the primary button, with wording such as 'Finish and save practice'
- [x] #2 'Back to the parent area' says it leaves the session open
- [x] #3 Keep practicing is secondary
- [x] #4 Tests cover the change; make test passes
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. In the kid-mode parent menu during play, put the end action first as the primary button, labelled 'Finish and save practice' (kid.menu.finish).
2. Relabel the leave button during play to say what it does. leave() finishes and saves the session before going to the child page, so it cannot say the session stays open; label it 'Save and go to the parent area' (kid.menu.saveAndLeave). After the session ended it keeps 'Back to the parent area'. Flag AC #2's wording for the owner.
3. Keep practicing becomes the last, secondary button (kid.menu.keepPracticing, US spelling).
4. Update kidmode/gatepause tests, add a test for order, classes and labels; SPEC 10 text and changelog.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Commit dbfb096. Menu during play: 'Finish and save practice' (primary, was 'End the session now' secondary), 'Save and go to the parent area' (secondary, was 'Back to the parent area'), 'Keep practicing' (secondary, last; was 'Keep practising' primary). After the session ended: 'Back to the parent area' and 'Close' unchanged. Keys: kid.menu.endNow -> kid.menu.finish, new kid.menu.saveAndLeave, kid.menu.keepPractising -> kid.menu.keepPracticing.
AC #2 needs owner review: leave() during play calls finishSession before going to the child page, so the session is not left open. The label says it saves instead of claiming the session stays open; behavior unchanged. If the owner wants a true 'leave open' path, that is a behavior change (session left unfinished until the next Start) for a follow-up.
Tests: two new kidmode tests (play order/classes/labels; post-end labels), updated kidmode and gatepause tests. tsc, ruff, vitest kidmode/gatepause/text pass (59 tests).

Review follow-up d7c4a03: Finish and save practice is disabled while leave() is in flight; the history test asserts leaving POSTs /end once. kidmode, gatepause, text vitest pass (59).

Owner on AC #2 (via the review session): 'Label is fine'. The relabel 'Save and go to the parent area' satisfies AC #2; leaving still finishes and saves the session.
Final validation: local main had no new commits (merge was a no-op, SPEC stays 1.83). tsc OK; kidmode, gatepause, text vitest pass (59, --maxWorkers=1, no Errors line). make test: ruff and format OK, pytest 1482 passed, web typecheck OK, web-test 50 files / 860 tests passed with one Unhandled Error: the pool timed out starting the gatepause.test.tsx worker under machine load (exit 2). That file passes on its own run above.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The kid-mode parent menu during practice now leads with the action the grown-up came for. 'Finish and save practice' is the first, primary button (was 'End the session now', outline). Leaving is relabelled 'Save and go to the parent area', because it also finishes and saves the session (owner OK'd this wording for AC #2), and it disables Finish while it saves. 'Keep practicing' (US spelling, was 'Keep practising', primary) is now the last, secondary button. After the session ended the menu is unchanged: Back to the parent area and Close. Text keys: kid.menu.finish, kid.menu.saveAndLeave, kid.menu.keepPracticing. SPEC section 10 and changelog 1.83. Verified by new kidmode tests (button order, classes and labels during play and after the end, Finish disabled while leaving, leaving POSTs /end once) and updated kidmode and gatepause tests; tsc, ruff, pytest and the web suite pass (gatepause run separately after a pool start timeout under load).
<!-- SECTION:FINAL_SUMMARY:END -->
