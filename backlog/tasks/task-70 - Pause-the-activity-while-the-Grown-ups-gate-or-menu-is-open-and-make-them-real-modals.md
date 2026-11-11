---
id: TASK-70
title: >-
  Pause the activity while the Grown-ups gate or menu is open, and make them
  real modals
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:52'
updated_date: '2026-11-11 19:35'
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
- [x] #1 Opening the gate or menu pauses the session clock, audio playback and any panel timeout; closing it resumes them where they were
- [x] #2 The gate and menu trap focus while open, close with Escape, and return focus to where it was
- [x] #3 Time spent in the gate does not count toward session length
- [x] #4 Vitest covers pause and resume of each timer, playback pause and focus handling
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

Finalization after review PASS: merged local main (1c399cb). Conflicts: KidMode imports (kept the TASK-47 stickerSchedule import beside Modal and the pause clock) and SPEC (Version 1.72, main's test list with the TASK-70 sentence appended, every changelog entry kept with TASK-70 renumbered 1.62 -> 1.72). main added no raw timers in kid mode; TASK-62's SecondTap still starts its timeout through clock.setTimeout. TASK-47's random sticker schedule broke the sticker test's fixed-try assumption, so gatepause.test.tsx now pins the schedule with the same vi.mock as kidmode.test.tsx. SPEC wording changed to avoid the UK spelling of the existing Keep practising label (the label itself belongs to TASK-79). Verification after the merge: tsc clean; vitest --maxWorkers=1 --testTimeout=60000 on pause, audio, gatepause, gate, kidmode, offline, activities and styles tests: 310 passed after the sticker-test fix (gatepause rerun 9/9), no Errors line.

Second merge of local main (TASK-62 landed). SecondTap keeps TASK-62's held/focused pause (timer restarts in full on release, window pointerup/pointercancel listeners, timer-bar restart via key) and its timeout effect now returns clock.setTimeout (deps add clock), so the gate and menu freeze the time left on top of that. The timer bar's animation-play-state is also paused while the gate is open (clock.subscribe into gatePaused state). SPEC: Version 1.78, TASK-70 entry renumbered 1.72 -> 1.78 after main's 1.77, the TASK-62 Second-tap timeout bullet in 10 gains a sentence on the gate keeping the time left. gatepause.test.tsx panel test now uses SECOND_TAP_MS (12 s after TASK-62) and checks the bar pauses and runs again. Verification: tsc clean; vitest --maxWorkers=1 --testTimeout=60000 on pause, audio, gatepause, gate, kidmode, offline, activities and styles tests: 313 passed plus the updated gatepause file rerun with activities (29 passed), no Errors line.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Kid mode now pauses behind the Grown-ups gate and the parent menu. A PauseClock (web/src/kid/pause.tsx) that KidMode provides and pauses while either dialog is open runs the time limit, the sticker, child feedback, the What did you hear? timeout and the listening gap; each keeps its time left and goes on when the dialog closes, so time in the gate does not count toward session length (the time limit is the only session clock; the server stores no duration). Playback is held with pauseAudio()/resumeAudio() (audio element and speechSynthesis), a carrier phrase waits before its recorded word while held, and a stop in between (End now, leaving) means nothing resumes. The gate and the menu are real modals through a shared Modal/useModal: focus moves in (the question input or the dialog, never a menu button), Tab and Shift+Tab are trapped, Escape closes, focus returns to where it was. Outside kid mode the clock never pauses. SPEC 10, 20, 1.72. Verified with new pause.test.tsx (8), audio.test.ts (+5) and gatepause.test.tsx (9) covering each timer, playback pause and resume, and focus handling; before the merge, make test (ruff, 1460 pytest, tsc, all 41 vitest files, 624 tests, reruns for load-related worker start timeouts) passed; after the merge, tsc and the touched vitest files (310 tests) passed. Not verified on a physical phone (iOS speechSynthesis.pause support).
<!-- SECTION:FINAL_SUMMARY:END -->
