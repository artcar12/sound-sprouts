---
id: TASK-32.2
title: First-session scoring explainer with skip and reopen (TASK-32b)
status: To Do
assignee: []
created_date: '2026-11-07 18:32'
updated_date: '2026-11-07 18:32'
labels:
  - frontend
  - ux
dependencies:
  - TASK-32.1
parent_task_id: TASK-32
type: feature
ordinal: 41000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Second step of TASK-32 (read its implementation plan; implementation waits until the owner has agreed it, TASK-32 AC #1). In kid mode the parent scores each try with three buttons (Correct, Close, Not yet; ScoreBar in web/src/activities/shared.tsx) and, after Close or Not yet, an optional 'What did you hear?' choice appears (SecondTap) that auto-skips after 6 seconds. Nothing explains either, so a first-time parent does not know what Close means, that the second tap is optional, or why it vanished. This ticket explains them in context at the first session, using the getting-started tips keys, tip component and hook from TASK-32.1, and proves the walkthrough can be skipped and reopened. Kid mode is child-facing: the explainer is a parent-facing card on the start screen, never mid-session. Wording comes from the text dictionary (SPEC 3.1) in the style of TASK-34.3.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 When walkthrough is on and 'scoring' is not in walkthrough_seen, the kid-mode start screen shows a 'For grown-ups' card above Let's play (not blocking it) that explains the three score buttons, using the same labels and icons as the score bar, that a 'What did you hear?' choice may follow Close or Not yet and is optional (tap one, Skip, or let it close by itself), and that the child only ever hears praise or encouragement
- [ ] #2 The card does not show when 'scoring' is in walkthrough_seen or walkthrough is off
- [ ] #3 Got it hides the card and saves 'scoring' into walkthrough_seen; starting the session while the card shows also saves it, so the card shows once per household
- [ ] #4 In the session started while the card was showing, the first 'What did you hear?' panel shows a one-line hint that it is optional and does not auto-skip; later panels in that session and in any other session auto-skip as before
- [ ] #5 The card has a Hide tips link that saves walkthrough false and hides it at once
- [ ] #6 Skip and reopen work end to end: after Hide tips (or Got it), turning Getting-started tips back on in Settings makes the card show again at the next session start
- [ ] #7 All new wording is dictionary keys (kid.scoringTips.*, activity.secondTap.tip), none inline; kid feedback lines are untouched and text.test.tsx passes
- [ ] #8 Tests (vitest, kid/kidmode.test.tsx and activities/activities.test.tsx): card shown with the real button labels; not shown when seen or walkthrough off; Got it and Hide tips PATCHes; starting marks it seen; first-panel hint and no auto-skip, later panels auto-skip; skip then reopen from Settings brings the card back (through renderAt); make test passes
- [ ] #9 SPEC section 10 (Scoring) describes the first-session explainer and the first panel that does not auto-skip, with a changelog entry
<!-- AC:END -->
