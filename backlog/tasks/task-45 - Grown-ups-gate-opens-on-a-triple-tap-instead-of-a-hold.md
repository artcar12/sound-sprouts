---
id: TASK-45
title: Grown-ups gate opens on a triple tap instead of a hold
status: Done
assignee:
  - '@claude'
created_date: '2026-11-10 02:26'
updated_date: '2026-11-10 02:37'
labels:
  - follow-up
dependencies: []
ordinal: 53000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The owner tested the kid-mode Grown-ups hold on the phone after TASK-33 (pointer capture, touch-action none) and TASK-43 (corner above the sticker overlay) and it still does not open the gate. Owner instruction, verbatim: "hold to tap still doesn't work. make it a double or triple tap instead of spending more time on it." Coordinator decision: triple tap, because a four-year-old produces a double tap by accident too easily. The press-and-hold step (HoldButton in web/src/kid/gate.tsx, SPEC 10 "Parent gate") is replaced by three quick taps; the adult question that follows and everything behind the gate stay as they are.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The kid-mode Grown-ups corner opens the parent gate on three taps, each within a short window of the previous one (window specified in SPEC 10); the count resets when the window passes
- [x] #2 A single or double tap does nothing visible beyond at most a subtle acknowledgement
- [x] #3 The control stays above the sticker overlay and below the gate (TASK-43 z-index order) and uses touch-action: none so a tap is never swallowed by a pan
- [x] #4 The pointer-capture and hold-progress code that only served the gate hold is removed (the confusion page hold-to-record keeps its own)
- [x] #5 SPEC 10 "Parent gate" describes the triple tap; the changelog (1.58) records the switch and the reason; section 20 lists the new tests
- [x] #6 Kid-mode and parent text about the gate says tap three times instead of hold, wherever the gate wording lives (common or both term sets)
- [x] #7 Vitest covers three taps opening, two taps not opening, a timeout resetting the count, and mouse, touch and pen pointers alike
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Tests first: rewrite web/src/kid/gate.test.tsx for a TapButton (three taps open, two do not, a 700 ms gap resets, mouse/touch/pen alike, right button ignored, keyboard via click, no double count of pointerdown + click); update kidmode.test.tsx and offline.test.tsx gate helpers to tap three times; move the TASK-43 styles.test corner checks to .taps / .taps.corner and add touch-action none on .taps (keep the .hold touch-action check: the confusion hold-to-record still uses .hold).
2. Replace HoldButton with TapButton in web/src/kid/gate.tsx: count primary pointerdowns (any pointer type), plus clicks with no recent pointerdown (keyboard, no pointer events); 700 ms max gap, reset on timeout; fire on the third. The dialog step that the back button opens becomes the same three taps. Remove pointer capture, HOLD_MS, --hold-ms, .hold-fill and .hold.holding rules.
3. CSS: .taps (touch-action none, user-select none), .taps.corner z-index 25, a faint fill per tap as the subtle acknowledgement.
4. Text: kid.gate.hold* keys become kid.gate.tap*; kid.empty.body says tap three times.
5. SPEC 10, 20, version 1.58 + changelog. make test, commit with task file, notes on TASK-33/TASK-43, Done.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Built: TapButton replaces HoldButton in web/src/kid/gate.tsx (TAPS = 3, TAP_GAP_MS = 700). A tap counts on pointerdown (button 0, isPrimary, any pointerType), so nothing depends on the touch lasting or a pointerup/click arriving; a click counts only if no pointerdown came in the last 1000 ms (keyboard Enter/Space, browsers without pointer events), so a normal tap is counted once. A gap over 700 ms resets the count. Removed: HoldButton, HOLD_MS, pointer capture/leave/cancel handling, the --hold-ms knob, the .hold-fill and .hold.holding rules.

Decisions: (1) the gate dialog step the browser back button opens was the same HoldButton, so it becomes the same triple tap ("Tap here"); the adult question and the parent menu are unchanged. GateDialog prop held -> tapped. (2) .hold and .hold-label stay with their touch-action none: the confusion page hold-to-record (SPEC 12) still uses them, so TASK-43 AC1 test stays and is relabelled; the gate buttons get a new .taps class (touch-action none, -webkit-tap-highlight-color transparent), .hold.corner became .taps.corner (z-index 25, between .reward 20 and .gate-backdrop 30), and the TASK-43 corner z-index test moved to .taps/.taps.corner. (3) Subtle acknowledgement: data-taps 1 or 2 tints a third or two thirds of the button faintly (accent 20%), back to none when the count resets. (4) 700 ms gap: comfortable for an adult tapping deliberately, short enough that a child tapping now and then rarely chains three.

Text (all in text/common.ts; kid-mode wording is not in the term sets, so plain.ts and clinical.ts had nothing to change): kid.gate.holdHint -> kid.gate.tapHint "Tap the button three times quickly.", kid.gate.holdHere -> kid.gate.tapHere "Tap here", kid.gate.holdFor -> kid.gate.tapThrice "Tap three times quickly" (aria-description), kid.empty.body now says Tap “Grown-ups” three times.

Tests: gate.test.tsx rewritten (10 tests); kidmode.test.tsx and offline.test.tsx gate helpers tap three times, the first gate test checks two taps then a 1 s pause then a tap does not open; styles.test.ts adds touch-action none on .taps. SPEC 10, 20, version 1.58 and changelog. make test: ruff clean, 1439 pytest passed, tsc clean, 592 vitest passed (39 files). No app/ change, so no make types. Not verified on a real phone: the owner will test on device.

Appended notes to TASK-33 (hold replaced, status unchanged) and TASK-43 (.hold.corner moved to .taps.corner, tests moved with it).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The kid-mode parent gate opens on three quick taps (each within 700 ms of the last, reset after a longer pause) instead of the 2-second hold that never worked on the phone. TapButton counts pointerdown from any pointer (and keyboard clicks), tints faintly on one or two taps, and keeps touch-action none and the corner z-index above the sticker overlay. HoldButton and its pointer-capture/hold-fill code are removed; gate text says tap three times; SPEC 10, 20, 1.58. Verified with make test (1439 pytest, 592 vitest, ruff, tsc green) in 3082450. On-device check is the owner's.
<!-- SECTION:FINAL_SUMMARY:END -->
