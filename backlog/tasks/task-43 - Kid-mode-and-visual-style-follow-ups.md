---
id: TASK-43
title: Kid mode and visual style follow-ups
status: Done
assignee:
  - '@claude'
created_date: '2026-11-09 02:26'
updated_date: '2026-11-10 02:37'
labels:
  - follow-up
dependencies: []
priority: low
ordinal: 51000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Low findings left after the TASK-33, TASK-35.1 and TASK-35.2 reviews (all PASS). TASK-33:
1. web/src/kid/gate.test.tsx: the real fix for the phone bug is CSS touch-action: none on .hold and no test guards it (jsdom cannot make the pan pointercancel). Add a test that reads web/src/styles.css and asserts the .hold block has touch-action: none. SPEC 20.
2. web/src/styles.css:912 (.reward) and web/src/kid/KidMode.tsx:319: the full-screen sticker overlay (z-index 20) covers the Grown-ups corner button while shown, so the hold is unreachable mid-game until the sticker is tapped away. Pre-existing.
TASK-35.1/35.2:
3. web/src/styles.css .kid block: kid tokens (--kid-ink, --kid-muted, --kid-line) equal the 35.1 soft values, not the pre-35.1 ones. State this in SPEC 3.2 so it is not read as a regression.
4. web/src/session.tsx:149-157: on a household switch style is undefined while the new settings load, so data-style is removed and the loading line renders in soft before the new style is set. No test covers the switch. Keep the old attribute until the new settings arrive.
5. In the playful style the Approved status pill is --ok-ink green on violet --accent-soft (contrast passes, reads odd). Consider mapping .status.approved to --ok-bg.
6. Fieldset legends sit on the panel top edge in every style (pre-existing since 35.1; visible in the Settings Look and Names for sounds fieldsets).
7. The Settings page nav row clips "Settings" at 390 px (overflow-x: auto, pre-existing).
8. Household.settings (spec, always {}) is still unused; drop it or document it (TASK-31 builder note).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A test asserts touch-action: none on the .hold rule in styles.css
- [x] #2 The Grown-ups hold is reachable while a sticker overlay shows (overlay does not cover the corner, or the sticker auto-clears), or the behaviour is recorded in SPEC 10
- [x] #3 SPEC 3.2 states that the kid tokens equal the 35.1 soft values
- [x] #4 Switching household keeps the previous data-style until the new settings arrive; vitest for the switch path
- [x] #5 Owner taste call on the playful Approved pill recorded and applied or declined
- [x] #6 Fieldset legends are placed inside the panel in every style, checked at 390 px
- [x] #7 The parent nav row no longer clips Settings at 390 px, or is left with a note
- [x] #8 Household.settings is removed or documented as reserved in SPEC 6
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Tests first: styles.test.ts reads styles.css for .hold touch-action none, Grown-ups corner z-index between .reward and the gate, legends floated inside the panel, nav wrapping, Approved pill on ok colors; style.test.tsx household switch keeps the previous data-style while the new settings load.
2. CSS: legend float/width/clear, .topbar nav flex-wrap, .status.approved on --ok-bg, .hold.corner z-index 25.
3. session.tsx: set data-style only when a style is known, remove only on unmount.
4. SPEC 3.2, 6, 10, 20 and changelog 1.56.
5. Check legends and nav at 390 px in the built-in browser against the real stylesheet.
6. make test, commit, finalize.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Originating tasks: TASK-33 review Lows 1 and 2, TASK-35.1 review round 2 L1, TASK-35.2 review Lows 1 to 3, TASK-31 builder Outside the ticket. The owner on-device check of TASK-33 AC #1 stays on TASK-33.

Decisions (builder, on the owner's behalf):
- AC2: the Grown-ups corner now sits above the sticker overlay (.hold.corner z-index 25; .reward is 20, the gate 30), so the hold works mid-sticker. The sticker already auto-clears after REWARD_MS (2.5 s) and on a tap; both recorded in SPEC 10 Parent gate. A child tapping the corner instead of the sticker does nothing, since it needs a 2 s hold.
- AC5: applied. .status.approved uses --ok-bg / --ok-ink in every style (semantic ok state instead of the accent tint, which in playful was violet). Removed the now unused --ok-ink on --accent-soft contrast pair; --ok-ink on --ok-bg was already checked.
- AC6: legend is floated, full width, padding 0, margin-bottom 8px, and 'legend + *' clears, so the legend is the panel's first line. In .stack fieldsets (flex) the float is ignored and the legend is a flex item; spacing is the stack gap plus 8px. Checked at 390 px in the built-in browser on a static page loading the real styles.css with Settings-like fieldsets, all four styles: legend 17px (13px plain) below the fieldset top, inside the panel.
- AC7: fixed, not left. .topbar nav wraps (flex-wrap: wrap, overflow-x removed). Same 390 px page: Settings wraps to a second row (left 16, right 109), nav scrollWidth equals clientWidth (358), no page horizontal scroll, all four styles.
- AC8: kept and documented. The TASK-31 note is stale: TASK-22 stores recording_retention in Household.settings (app/retention.py) and the household export includes it, so dropping the column would lose data. SPEC 6 now says it stays as the home for later non-display household settings. No migration.
- AC4: session.tsx sets data-style only when the active household's style is known and removes it only on unmount, so a switch keeps the old look until the new settings arrive.
- AC3: verified --kid-ink/--kid-muted/--kid-line equal :root --ink/--muted/--line (#2b2622, #6b6158, #e8dfd2); stated in SPEC 3.2.

Validation: make test green (ruff all checks passed, pytest 1439 passed, vitest 39 files / 586 tests passed). New tests failed before the change (5 failures) and pass after. 390 px layout checked in the built-in browser (Claude desktop preview pane) on a static page with the real styles.css, not Playwright.

Fix round 1 (reviewer Low, session.tsx failed load after a switch). Decision: clear the attribute rather than keep the previous look. When the switched-to household's display settings fail to load, style is unknown and error is set, so HouseholdProvider removes data-style and the error screen (error.loadDisplay, Try again) shows soft, as before TASK-43 and as a failed first load does; the old household's look would dress a screen that belongs to the new one. A failed reference load with the settings known keeps the household's look (the clear only runs while style is unknown). Retry keeps soft through the loading line, then the new style applies. Tests in web/src/parent/style.test.tsx: failed load after a switch drops calm to no attribute, then Try again sets playful; reference failure keeps calm. SPEC 3.2 and 20 say so, changelog 1.57; the SPEC header line was still 1.55 and now reads 1.57.

2026-11-09, TASK-45 (3082450): the gate buttons moved from .hold to a new .taps class. The AC1 test on .hold touch-action none stays (the confusion page hold-to-record still uses .hold) and a matching .taps test was added; the AC2 corner z-index test now reads .taps.corner and .taps (z-index 25 between .reward and .gate-backdrop, unchanged).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Kid mode and style follow-ups: the Grown-ups corner sits above the sticker overlay, a household switch keeps the previous data-style until its settings load, legends sit inside their panel, the parent nav wraps at phone width, the Approved pill uses the ok colors, and Household.settings is documented as kept (it holds recording_retention). SPEC 3.2, 6, 10, 20, changelog 1.56. Verified by new styles.test.ts and style.test.tsx tests, make test green, and a 390 px browser check of the real stylesheet.
<!-- SECTION:FINAL_SUMMARY:END -->
