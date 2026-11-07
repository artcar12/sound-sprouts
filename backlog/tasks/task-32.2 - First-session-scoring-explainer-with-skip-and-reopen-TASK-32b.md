---
id: TASK-32.2
title: First-session scoring explainer with skip and reopen (TASK-32b)
status: Done
assignee:
  - '@claude'
created_date: '2026-11-07 18:32'
updated_date: '2026-11-07 19:19'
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
- [x] #1 When walkthrough is on and 'scoring' is not in walkthrough_seen, the kid-mode start screen shows a 'For grown-ups' card above Let's play (not blocking it) that explains the three score buttons, using the same labels and icons as the score bar, that a 'What did you hear?' choice may follow Close or Not yet and is optional (tap one, Skip, or let it close by itself), and that the child only ever hears praise or encouragement
- [x] #2 The card does not show when 'scoring' is in walkthrough_seen or walkthrough is off
- [x] #3 Got it hides the card and saves 'scoring' into walkthrough_seen; starting the session while the card shows also saves it, so the card shows once per household
- [x] #4 In the session started while the card was showing, the first 'What did you hear?' panel shows a one-line hint that it is optional and does not auto-skip; later panels in that session and in any other session auto-skip as before
- [x] #5 The card has a Hide tips link that saves walkthrough false and hides it at once
- [x] #6 Skip and reopen work end to end: after Hide tips (or Got it), turning Getting-started tips back on in Settings makes the card show again at the next session start
- [x] #7 All new wording is dictionary keys (kid.scoringTips.*, activity.secondTap.tip), none inline; kid feedback lines are untouched and text.test.tsx passes
- [x] #8 Tests (vitest, kid/kidmode.test.tsx and activities/activities.test.tsx): card shown with the real button labels; not shown when seen or walkthrough off; Got it and Hide tips PATCHes; starting marks it seen; first-panel hint and no auto-skip, later panels auto-skip; skip then reopen from Settings brings the card back (through renderAt); make test passes
- [x] #9 SPEC section 10 (Scoring) describes the first-session explainer and the first panel that does not auto-skip, with a changelog entry
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Tests first: kidmode.test.tsx (card with real score labels/icons; hidden when seen or tips off; Got it PATCH walkthrough_seen [scoring]; Hide tips PATCH walkthrough false; starting marks seen; first SecondTap in that session shows the hint and waits, later ones auto-skip; next session auto-skips; skip then reopen from Settings brings the card back via renderAt); activities.test.tsx (SecondTap tip prop: hint line, no auto-skip, onTipShown once; without it auto-skips).
2. shared.tsx: export SCORE_BUTTONS (labels + icons) for ScoreBar and the card; SecondTap gains tip/onTipShown: when tip is on at mount it shows activity.secondTap.tip and no timer.
3. ActivityEnv gains secondTapTip/onSecondTapTip; SayIt and MinimalPairs pass them through.
4. KidMode: ScoringTips card on the start screen above Let's play when walkthrough on and scoring unseen; Got it = markSeen, Hide tips = hide; start() with the card showing marks seen (errors ignored) and arms the hint for that session only; the hint is consumed when the first panel shows.
5. Wording: kid.scoringTips.* (score.<result> family added to text.test FAMILIES) and activity.secondTap.tip in common.ts; small CSS.
6. SPEC 10 Scoring paragraph, version 1.25, changelog. make test, commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions:
- The card lists each score button as its own line (icon from SCORE_BUTTONS, now exported from activities/shared.tsx and used by ScoreBar too, plus the activity.score.* label filled into kid.scoringTips.score.<result>), rather than one kid.scoringTips.buttons line, so icons and labels can't drift from the bar. text.test FAMILIES gains kid.scoringTips.score. over the results. Extra keys beyond the plan list: kid.scoringTips.intro and the score.* family.
- The heard line fills Close, Not yet and Skip from the activity keys; 'What did you hear?' itself is written in the sentence (activity.secondTap.title carries '(optional)', which reads badly inside quotes).
- Hint wording: 'Optional: tap what you heard, or Skip. Next time this closes by itself.' The second sentence explains why later panels vanish.
- Close is described as 'nearly right. It counts as part of a right answer.' (no number, since close_weight is configurable).
- SecondTap gains tip/onTipShown. The tip is captured at mount (useState), so the first panel keeps its hint and no timer even after kid mode lets go of it; the timer bar is hidden on that panel. Kid mode arms the tip only when Let's play was tapped with the card showing (a ref kept across a failed start, so Try again keeps it), and clears it when a panel reports it shown, so a session with no second tap does not carry it into the next session... it is reset at each successful start.
- Starting marks 'scoring' seen fire-and-forget; a failed save is ignored (the card shows again next time) and never blocks the session. Got it and Hide tips use useAction with an ErrorBanner on the card.
- Reopen after Got it: the Settings checkbox reflects walkthrough only, so after Got it (tips still on) the parent unchecks and re-checks it to bring the card back; tested both paths. After Hide tips one check does it.
- storedSettings (PATCH handler that keeps what was sent) moved from parent/walkthrough.test.tsx to test/render.tsx for reuse; kidRoutes now has it by default, so existing kid-mode tests see the card and the first-panel hint (they already click Skip).
- Not checked on a device: card layout on a phone start screen (CSS is a capped, left-aligned card like .parent-details).
Validation: make test green (ruff, 867 pytest, tsc, 167 vitest; +7 kidmode, +2 activities).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Kid-mode start screen shows a one-time 'For grown-ups' scoring card (score buttons with the bar's own labels and icons, the optional 'What did you hear?' choice, praise only) while tips are on and 'scoring' unseen; Got it or starting marks it seen, Hide tips turns tips off; the first second-tap panel of that session shows an optional hint and does not auto-skip, later ones do. Wording in kid.scoringTips.* and activity.secondTap.tip; SPEC 10 and 1.25 changelog. Verified with make test (867 pytest, 167 vitest), including end-to-end skip and reopen through Settings.
<!-- SECTION:FINAL_SUMMARY:END -->
