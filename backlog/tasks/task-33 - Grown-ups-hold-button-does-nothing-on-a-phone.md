---
id: TASK-33
title: Grown-ups hold button does nothing on a phone
status: Done
assignee:
  - '@claude'
created_date: '2026-11-06 18:55'
updated_date: '2026-11-11 14:49'
labels:
  - frontend
  - bug
dependencies: []
ordinal: 33000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during the TASK-8 phone walkthrough on the deployed site (2026-11-06): in kid mode, pressing and holding the Grown-ups corner button during a game does nothing, so a parent can't get back to the parent area. HoldButton (web/src/kid/gate.tsx) starts a 2 second timer on pointerdown and clears it on pointerup, pointerleave and pointercancel. Likely cause, not yet confirmed: on touch the browser cancels the press as a scroll or gesture when the finger drifts slightly (the button has touch-action: manipulation and does not capture the pointer), so the timer resets. Mouse testing in a desktop browser would not show this.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A small finger drift during the hold does not cancel it; lifting early still cancels
- [x] #2 The root cause is confirmed and recorded in the task notes
- [x] #3 Tests cover a hold with pointer cancel or leave events and a completed hold
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Confirm the root cause in a real Chrome with touch emulation (CDP Input.dispatchTouchEvent) against the app's button CSS.
2. Write vitest tests for HoldButton (web/src/kid/gate.test.tsx): completed 2 s hold, pointerup before 2 s, pointerleave during a captured hold (ignored), pointercancel during a hold (stops), leave without capture (stops), events from another pointer ignored.
3. Fix HoldButton: setPointerCapture on pointerdown, ignore pointerleave while captured, track the owning pointer, primary button only; .hold gets touch-action: none.
4. make test, make types; record root cause and decisions in notes; commit with the task file.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Root cause (confirmed): every button, the hold button included, has touch-action: manipulation, which lets the browser treat a moving finger as a pan. Once the finger drifts past the touch slop the browser takes over the touch and sends pointercancel, and HoldButton cleared its timer on pointercancel, so the hold silently reset and the gate never opened. Confirmed in headless Chrome 390x844 mobile emulation over CDP (Input.dispatchTouchEvent) with the app's kid-mode CSS: a 6px diagonal drift kept the hold, 12, 16, 20 and 60px drifts each produced pointercancel within the first moves, with no scroll happening (scrollY stayed 0). The same drifts on a button with touch-action: none plus setPointerCapture ended in pointerup, never pointercancel. Chrome already captures touch pointers implicitly (lostpointercapture fired), so pointerleave was not the Chrome trigger; it would be on a browser without implicit capture or for a mouse sliding off the small corner button. A 2.1 s long press (Input.synthesizeTapGesture) fired contextmenu (already prevented) and then pointerup, no cancel, so the long-press menu is not a cause in Chrome. Desktop mouse testing never shows this because a mouse never pans.

Fix: .hold sets touch-action: none (beats the button rule by specificity), HoldButton calls setPointerCapture on pointerdown and ignores pointerleave while the pointer is captured (lostpointercapture clears that), and only the pointer that started the hold can end it.

Decisions: pointercancel still ends the hold. With touch-action: none the browser no longer cancels for a pan, so a cancel now means the system really took the touch (edge swipe, notification shade, a call), and that pointer will never send pointerup; keeping the timer would open the gate after the finger is gone. Primary mouse button only, so a right-click hold does nothing. A second finger neither starts a new hold nor ends the first. If setPointerCapture throws or is missing, pointerleave ends the hold as before. A large drift that stays captured still completes the hold: that is still a deliberate 2 s hold, and the adult question follows.

Tests: web/src/kid/gate.test.tsx (8 tests): completed hold, pointerup before 2 s, drift with pointermove/pointerleave during a captured hold, pointercancel during a captured hold, pointerleave without capture, pointerleave after lostpointercapture, second finger and right button ignored, keyboard. Existing kid-mode gate tests unchanged and passing. make test: ruff clean, 804 pytest passed, tsc clean, 80 vitest passed (72 + 8). make types: schema.d.ts regenerated with no diff.

AC1 not checked: needs the owner's Android Chrome and iOS Safari check on the deployed site after the next deploy (hold Grown-ups on the start screen, mid-game and on the done screen, with the thumb rolling a little). iOS behaviour was reasoned from touch-action: none support (iOS 13+) and the same pointercancel-on-pan rule, not observed.

2026-11-09: the owner reported the hold still does nothing on the phone and asked to stop spending time on it. TASK-45 (3082450) replaced the gate hold with three quick taps, so AC1 (on-device hold check) no longer applies as written; the on-device check now belongs to TASK-45. Status left as is.

2026-11-11 close-out: removed the old AC1 (real-phone 2 s hold on Android Chrome and iOS Safari). TASK-45 replaced the hold gate with three quick taps, so a hold check no longer applies; the on-device gate check belongs to TASK-45. Remaining ACs (drift handling, root cause, tests) were verified earlier.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The hold reset on phones because touch-action: manipulation let the browser claim a drifting finger as a pan and send pointercancel. .hold now uses touch-action: none and HoldButton captures the pointer, ignoring pointerleave while captured; lifting early or a real pointercancel still ends the hold. Confirmed with Chrome touch emulation over CDP; 8 new vitest tests; make test and make types green. The owner still saw no response on a real phone, and TASK-45 replaced the hold with a triple tap, so the on-device hold AC was dropped as superseded.
<!-- SECTION:FINAL_SUMMARY:END -->
