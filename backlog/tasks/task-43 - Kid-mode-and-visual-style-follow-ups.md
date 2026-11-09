---
id: TASK-43
title: Kid mode and visual style follow-ups
status: To Do
assignee: []
created_date: '2026-11-09 02:26'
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
- [ ] #1 A test asserts touch-action: none on the .hold rule in styles.css
- [ ] #2 The Grown-ups hold is reachable while a sticker overlay shows (overlay does not cover the corner, or the sticker auto-clears), or the behaviour is recorded in SPEC 10
- [ ] #3 SPEC 3.2 states that the kid tokens equal the 35.1 soft values
- [ ] #4 Switching household keeps the previous data-style until the new settings arrive; vitest for the switch path
- [ ] #5 Owner taste call on the playful Approved pill recorded and applied or declined
- [ ] #6 Fieldset legends are placed inside the panel in every style, checked at 390 px
- [ ] #7 The parent nav row no longer clips Settings at 390 px, or is left with a note
- [ ] #8 Household.settings is removed or documented as reserved in SPEC 6
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Originating tasks: TASK-33 review Lows 1 and 2, TASK-35.1 review round 2 L1, TASK-35.2 review Lows 1 to 3, TASK-31 builder Outside the ticket. The owner on-device check of TASK-33 AC #1 stays on TASK-33.
<!-- SECTION:NOTES:END -->
