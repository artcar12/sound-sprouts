---
id: TASK-32
title: First-run walkthrough for parents (plan first)
status: Done
assignee: []
created_date: '2026-11-06 18:54'
updated_date: '2026-11-07 19:19'
labels:
  - frontend
  - ux
dependencies:
  - TASK-34.1
ordinal: 32000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From the TASK-8 phone walkthrough (2026-11-06). A first-time parent gets stuck: after adding a child, nothing says the next step is to make a goal, that targets only exist once a goal is approved, or how to score a session. There are no suggested targets and no Approve button until a draft goal exists. The user wants a guided walkthrough that explains each step in context (add child, make goal, approve, start practice, score attempts), planned before anything is built. Wording should come from the plain-language dictionary (TASK-34).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A written plan for the walkthrough (steps, where it appears, how it is dismissed and reopened) is agreed with the user before implementation
- [x] #2 After adding a child with no approved goals, the child page tells the parent the next step and links straight to making a goal
- [x] #3 After approving a goal, the parent is pointed to Start practice
- [x] #4 The first session explains the scoring buttons and the optional What did you hear panel
- [x] #5 The walkthrough can be skipped and reopened later
- [x] #6 Tests cover the no-goal child page, the post-approve prompt and skip and reopen
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Plan for AC #1 (needs the owner's agreement before any child starts).

Where a first-time parent gets stuck today: ChildForm sends a new child to its page (/parent/children/:id), which shows Start practice as the primary button even with nothing to practise, "No goals yet." under two secondary links (Pick from lists, Paste SLP goals) and "Nothing yet. Approve a goal to start practising." under Targets. GoalFromLists and GoalFromText land on GoalReview (/parent/goals/:id), where Approve only exists on a draft; after Approve the screen says "Approved. N targets are now in practice." and nothing points onward. Kid mode (/kid/:id, inside HouseholdProvider) starts with "Let's play"; the three score buttons (ScoreBar) and the optional "What did you hear?" second tap (SecondTap, auto-skips after 6 s) in web/src/activities/shared.tsx are never explained.

1. Steps and where each appears (in context, on the screen where the step happens; no tour library, no overlay that walks between screens).
   - Add child: the children list empty state already says to add one; no change. After saving a new child, the parent lands on the child page, where step 2 picks up.
   - Make a goal (AC #2): on ChildPage, when the child has no approved goal and no draft, a "next step" panel at the top (below the band notices, above Settings) says the next step is to make a goal and links straight to Pick from lists and Paste SLP goals (same routes as the Goals section). While that panel shows, Start practice in the page head is a secondary button, not the primary one.
   - Approve (AC #2, the in-between state): when the child has a draft goal but no approved goal, the same panel says to check and approve the draft, with a link to the newest draft (/parent/goals/:id). This is the "no Approve button until a draft exists" confusion from the ticket.
   - Start practice (AC #3): on GoalReview, whenever the goal is approved (so right after Approve, and when the parent opens an approved goal later), the approved banner gains a "Next: start practice" line with a Start practice link to /kid/:childId. The ChildPage panel disappears once an approved goal exists, and Start practice is primary again.
   - Score attempts and the "What did you hear?" panel (AC #4): in kid mode, a parent-facing "For grown-ups" card on the start screen (above Let's play, not blocking it) explains the three buttons and that, after Close or Not yet, an optional "What did you hear?" choice appears that can be skipped or left to close by itself, and that the child only ever hears praise or encouragement. It shows the button labels and icons from ScoreBar's own keys (activity.score.*), so the explainer never drifts from the buttons. In the session that starts while the card is showing, the first SecondTap shows one extra hint line ("Optional: tap what you heard, or Skip") and does not auto-skip (recommendation; owner to confirm, decision 4). The card never shows mid-session and never shows to a child alone: it is text on the start screen a parent sees before tapping Let's play.
   - Walkthrough tips vs. permanent prompts: the ChildPage next-step panel's title and links and the GoalReview Start practice link are the fix for the dead end, so they always show (they disappear on their own once the step is done). The walkthrough part is the explaining: the "why" line under each prompt (targets only exist once a goal is approved; nothing is practised until you approve; practice picks from the approved targets), plus the kid-mode scoring card. Those are the parts "Hide tips" removes.

2. Skip and reopen (AC #5): two new keys on the household display settings (SPEC 6, TASK-31 pattern), no new table.
   - walkthrough: bool, default true. "Show getting-started tips". Every tip has a "Hide tips" link that PATCHes {walkthrough: false}; the tip is replaced by nothing (a one-time toast is not needed: the Settings hint says where to turn them back on).
   - walkthrough_seen: list of step ids, default [], typed as a Literal list (today only "scoring"). One-time tips record themselves here: the scoring card adds "scoring" when the parent taps "Got it" or starts the session while the card is showing (the in-session hint then covers that session). It is a list, not a bool, so a later one-time tip is a new Literal value, not a new key.
   - Reopen: Settings, Display section, a "Getting-started tips" checkbox bound to walkthrough. Turning it on PATCHes {walkthrough: true, walkthrough_seen: []}, so the scoring card shows again at the next session start.
   - Why per household, not per device (localStorage) or per child: it follows the parent from phone to iPad like the other display settings, and a parent learns scoring once, not once per child. Why not derived from data (e.g. "household has no sessions yet"): that can't be reopened, and the owner's household already has sessions. A missing key reads as its default, so existing households (the owner's included) see the tips once, with no migration.
   - Backend change is small: two defaulted fields on DisplaySettings, optional on DisplaySettingsPatch, make types, DEFAULT_DISPLAY in web/src/session.tsx and web/src/test/render.tsx, pytest in tests/api/test_display_settings.py for defaults, patching both keys, and rejecting an unknown step id.

3. Wording: dictionary keys only (SPEC 3.1), no inline text. None of these name a clinical idea, so they go in common (both term sets untouched) unless a builder finds one that does, in which case it is a term key in both sets per 3.1. Style follows the TASK-34.3 guide (say what to do, "your child", short sentences, sentence case, no em dashes). Keys (final wording is the builder's draft, checked by the reviewer; decision 5):
   - 32.1, in a new web/src/text/parent/walkthrough.ts spread into common: parent.walkthrough.hideTips; parent.walkthrough.next.makeGoal.title, .tip; parent.walkthrough.next.approveDraft.title, .tip, .open; parent.walkthrough.next.startPractice.title, .tip, .link; and parent.settings.walkthrough, parent.settings.walkthroughHint (in text/parent or common, wherever the other parent.settings.* keys live). The make-goal links reuse parent.childPage.pickFromLists and parent.childPage.pasteSlpGoals.
   - 32.2, in common with the other kid keys: kid.scoringTips.label (aria), .title, .buttons (with {correct}, {close}, {notYet} filled from activity.score.*), .heard, .praiseOnly, .gotIt, .hideTips; activity.secondTap.tip for the in-session hint line.
   - text.test.tsx needs no change; its source scan picks up the new keys.

4. Tests (AC #6; SPEC 20 lists the backend tests that matter most and the vitest suites hold the screen behaviour, so these go in the existing suites with web/src/test/render.tsx helpers):
   - 32.1, web/src/parent/children.test.tsx or goals.test.tsx: a child with no goals shows the make-goal panel with working links to both goal routes and Start practice not primary; a child with only a draft shows the approve-draft panel linking to that draft; a child with an approved goal shows no panel; Approve on GoalReview shows the start-practice prompt linking to /kid/:childId; with walkthrough off (a walkthroughOff() helper next to badgesOn()) the prompts still show but the tip lines don't; "Hide tips" PATCHes {walkthrough: false} and hides the tips at once; the Settings checkbox reflects the key and turning it on PATCHes {walkthrough: true, walkthrough_seen: []}. pytest for the two keys.
   - 32.2, web/src/kid/kidmode.test.tsx and activities/activities.test.tsx: the start screen shows the scoring card with the real button labels when walkthrough is on and "scoring" unseen; not when seen, not when walkthrough is off; Got it PATCHes walkthrough_seen ["scoring"] and hides it; Hide tips PATCHes {walkthrough: false}; starting with the card showing marks it seen and the first SecondTap shows the hint and does not auto-skip, while a later SecondTap (and any SecondTap outside that session) auto-skips as before; skip then reopen from Settings brings the card back at the next start (end to end through renderAt).

5. SPEC: 6 gains the two keys; 3.1 is unchanged except listing parent.walkthrough.* and kid.scoringTips.* as normal common keys if a builder thinks it needed; 10 (Scoring) gets one sentence on the first-session explainer and the non-auto-skipping first panel; changelog 1.24 (32.1) and 1.25 (32.2).

Split (each child is one builder session plus review):
- 32.1 Child page next step and post-approve prompt: the two display-settings keys (backend, types, defaults, Settings checkbox with reopen), the shared tip pieces (a small WalkthroughTip component with the Hide tips link, and a useWalkthrough() hook giving {on, seen(step), markSeen(step), hide()} over useHousehold().display/updateDisplay), the ChildPage panel and GoalReview prompt, their tests, SPEC 6 and changelog. Parent AC #2, #3, and the no-goal page and post-approve parts of #6.
- 32.2 First-session scoring explainer with skip and reopen: the kid-mode card, the first-panel hint and timer change, skip and reopen tests end to end, SPEC 10 and changelog. Depends on 32.1 (keys, hook, tip component, Settings control). Parent AC #4, #5, and the skip-and-reopen part of #6.
Cut notes: AC #5's machinery (keys, Hide tips, Settings reopen) lands in 32.1 because 32.1's tips need it too; 32.2 owns proving skip and reopen end to end on the step the AC is really about. AC #1 stays on the parent.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-11-07: owner approved all six plan decisions as proposed (prompts always show; two display-settings keys walkthrough/walkthrough_seen with Settings reopen; scoring card on kid start screen; first SecondTap hint without auto-skip; builder drafts wording, reviewer checks; Start practice secondary while panel shows).

2026-11-07: closed after children 32.1 (f15cdc9) and 32.2 (b5f91e4). Each AC checked against main with make test green (867 pytest, 167 vitest):
- #2: ChildPage NextStep panel (make a goal with links to Pick from lists and Paste SLP goals; check and approve the newest draft), Start practice secondary meanwhile; parent/walkthrough.test.tsx.
- #3: GoalReview approved state shows Next: start practice with a link to /kid/:childId, after Approve and when opened later; parent/walkthrough.test.tsx.
- #4: kid-mode start screen 'For grown-ups' scoring card (buttons with the bar's labels and icons, optional What did you hear?, praise only), and the first second-tap panel of that session shows an optional hint and waits; kid/kidmode.test.tsx, activities/activities.test.tsx.
- #5: walkthrough / walkthrough_seen display settings, Hide tips on every tip and on the card, Settings 'Show getting-started tips' reopens (clears seen); end to end in kidmode.test.tsx (Hide tips then reopen, Got it then off/on) and walkthrough.test.tsx.
- #6: tests above, plus pytest for the two keys in tests/api/test_display_settings.py.
SPEC: 6 (1.24) and 10 (1.25).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
First-run walkthrough for parents, in two children: 32.1 added the walkthrough display settings, the child page next-step panel, the post-approve Start practice prompt and the Settings reopen; 32.2 added the one-time kid-mode scoring card and the waiting, explained first 'What did you hear?' panel, with skip and reopen tested end to end. All ACs verified on main with make test (867 pytest, 167 vitest).
<!-- SECTION:FINAL_SUMMARY:END -->
