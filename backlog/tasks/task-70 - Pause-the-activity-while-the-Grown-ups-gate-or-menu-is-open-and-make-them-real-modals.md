---
id: TASK-70
title: >-
  Pause the activity while the Grown-ups gate or menu is open, and make them
  real modals
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-11 16:52'
updated_date: '2026-11-11 18:39'
labels:
  - frontend
  - kid-mode
  - bug
dependencies: []
priority: high
ordinal: 78000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 20). In kid mode, activity timers, listening playback and the What did you hear timeout keep running behind the Grown-ups gate, and the gate and menu have no focus trap or focus restore. A correctness bug as much as UX. TASK-45 and TASK-43 covered opening the gate, not this.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Opening the gate or menu pauses the session clock, audio playback and any panel timeout; closing it resumes them where they were
- [ ] #2 The gate and menu trap focus while open, close with Escape, and return focus to where it was
- [ ] #3 Time spent in the gate does not count toward session length
- [ ] #4 Vitest covers pause and resume of each timer, playback pause and focus handling
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. New web/src/kid/pause.tsx: a PauseClock store (paused flag, subscribe, setTimeout that freezes its remaining time while paused and resumes it), PauseProvider, usePauseClock (default clock that never pauses, so activities outside kid mode and existing tests are unchanged) and usePausableTimeout(active, ms, fn).
2. Hookups (small edits in existing timer code): KidMode time-limit and sticker timers use the clock; activities/shared.tsx useAfter and SecondTap timeout use it (coordinate with TASK-62: its panel timer only needs to keep using the clock); Listening's gap timer uses clock.setTimeout.
3. Audio: pauseAudio()/resumeAudio() in kid/audio.ts (HTMLAudioElement pause/play, speechSynthesis pause/resume), resuming only what the pause stopped; stopAudio() forgets it so End now / Back to parent never resume.
4. KidMode: paused = gate open or menu open; provide the clock and pause/resume audio on change. Session length is only the client time-limit timer (the server stores no duration), so pausing it covers AC3.
5. Modal focus: useModal hook in gate.tsx for GateDialog and the parent menu: remember the focused element, focus the dialog (the question input still takes focus), trap Tab and Shift+Tab, Escape closes (gate: Back to practice, menu: Keep practising), restore focus on close if the element is still in the document.
6. Vitest: pause.test.tsx (clock and hook), audio pause/resume, kidmode pause of time limit, sticker, feedback, second-tap and listening timers, focus trap/Escape/restore. SPEC 10 parent gate paragraph, 20, version and changelog. make test, commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Built: new web/src/kid/pause.tsx with createPauseClock (paused flag, subscribe, setTimeout returning a cancel that freezes the time left while paused and resumes it; a timer set while paused starts on resume), PauseProvider, usePauseClock (outside a provider a clock that never pauses, so activities elsewhere and activities.test.tsx are unchanged) and usePausableTimeout. KidMode owns one clock (useState), paused = gate open or menu open, applied in a useLayoutEffect that also calls pauseAudio()/resumeAudio().

Edits inside existing timer code (kept minimal for parallel branches): KidMode time-limit and sticker effects return clock.setTimeout(...) instead of setTimeout/clearTimeout; activities/shared.tsx useAfter is now a wrapper over usePausableTimeout, SecondTap's existing effect returns clock.setTimeout (deps gain clock); Listening's gap timer is clock.setTimeout with a cancel. <PauseProvider> wraps <main> and the menu's two divs became <Modal>; inner lines were deliberately not re-indented to keep merges with TASK-47/51/60/63 small. Hand-over for TASK-62 and the KidMode branches in the shared notes folder (task-70-pause-hookup.md): its panel timer only needs to keep using clock.setTimeout to pause with the gate.

Audio (kid/audio.ts): pauseAudio() holds the shared element if it is playing and pauses speechSynthesis if speaking or pending; resumeAudio() resumes only what was held. stopAudio() (and therefore every new playModel, End now, leaving, unmount) forgets the hold, so closing the menu after End now resumes nothing. playModel waits at its step boundaries (after a carrier's first TTS part and after the recording) while held, so a browser whose speechSynthesis ignores pause() cannot start the recorded word behind the gate. speechSynthesis.pause/resume are called optionally (pause?.()) because the test speech mock and some browsers lack them.

AC3: the server stores no session duration (started_at only for grouping; ended_at is the last attempt time), so session length is the client time-limit timer, which is paused.

Modals (kid/gate.tsx): useModal(ref, onEscape) and a Modal component (backdrop + role=dialog, aria-modal, tabIndex -1). On open it remembers document.activeElement and focuses the dialog unless focus is already inside (the gate question's input still takes focus, via its own effect that runs after); Tab/Shift+Tab wrap between the first and last focusable; Escape calls onEscape (gate: onCancel, Back to practice; menu: Keep practising); on close focus returns to the remembered element if still connected. Initial focus is never a menu button, so Enter cannot end the session by accident. GateDialog and the parent menu use it. styles.css: .gate:focus has no outline (the container takes focus; buttons keep their rings).

Tests: kid/pause.test.tsx (8), kid/audio.test.ts (+5), new kid/gatepause.test.tsx (9: time limit through gate and menu, feedback, What did you hear? timeout, sticker, listening gap, speech pause/resume and none after End now, focus for the gate question step, the back-button tap step and the menu). gatepause tests use walkthroughOff (the scoring-tips session's first panel waits by design) and a 30 s describe timeout (long fake-time jumps were slow under load). SPEC 10 new paragraph after Parent gate, 20 test list, version 1.62 and changelog.

Not verified on a real phone: whether iOS Safari honours speechSynthesis.pause()/resume() (the step-boundary wait covers the recording; a TTS word itself may finish behind the gate on such a browser).

Verification: make test ran ruff (clean), 1460 pytest passed, tsc clean; its vitest step reported 168/168 tests passed but 26 files never started (vitest-pool worker start timeouts, load average up to 185 from parallel sessions). Rerun with --maxWorkers=2: 33 files / 513 tests passed, 8 files again could not start a worker; those 8 run on one worker: 111 passed. Every one of the 41 files passed, 624 tests, no assertion failures.
<!-- SECTION:NOTES:END -->
