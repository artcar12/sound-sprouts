---
id: TASK-66
title: 'One recording pattern everywhere: start, stop, preview, save, record again'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:51'
updated_date: '2026-11-11 19:16'
labels:
  - frontend
  - ux
dependencies: []
priority: medium
ordinal: 74000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 16). Recording works three different ways: hold-to-record for mix-ups (the hold can be lost to the mic permission prompt), tap-start then stop-and-save at once for sound models, start/stop/preview/save for listener checks. Failed uploads can lose the clip.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Mix-up audio, sound model recordings and listener check recordings use one shared recorder control with start, stop, preview, save and record again
- [x] #2 A failed upload keeps the clip and offers to try saving again
- [x] #3 Each recorder says whose voice it is recording (the child, or you)
- [x] #4 Vitest covers the shared control, including a denied mic permission and a failed upload
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. New shared control web/src/parent/RecordClip.tsx on top of useRecorder: tap Start, tap Stop, then a preview (audio) with Save, Record again and Remove; a voice line says whose voice it records (the child by name, or you).
2. Save mode (sound models, listener checks): the control uploads through a save(blob) prop; on failure the clip stays with the error and the button reads Try saving again. Form mode (mix-ups): no Save button, the clip goes up with the entry's Save (it already stays on a failed save).
3. Record again keeps the current clip until a new one is stopped, so a refused mic never loses it.
4. Swap it in as small local replacements: HoldToRecord in ConfusionPage, Recorder in WordsPage (word cards and sounds on their own), RecordProbe in IntelligibilityPage. Hold-to-record goes (its mic-prompt problem is the reason for the task); drop the now unused .hold CSS and its style test line.
5. Text: new parent.recorder.* keys in common.ts (additive); old page keys left in place to avoid conflicts with parallel tasks.
6. Tests: RecordClip vitest (start/stop/preview/save, denied mic, failed upload then retry, record again, voice line); update confusion, sound-models, intelligibility tests for the new flow.
7. SPEC 12, 13, 17 wording plus changelog; make test.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented: shared control web/src/parent/RecordClip.tsx (save mode uploads itself, form mode hands the clip to the mix-up form). Swapped in for HoldToRecord (ConfusionPage), Recorder (WordsPage word cards and Sounds on their own) and RecordProbe (IntelligibilityPage). Hold-to-record removed with its .hold CSS and style check. Record again keeps the old clip until a new one is stopped; a failed upload keeps the clip and the button reads Try saving again; a voice line names the child or says your voice. New keys parent.recorder.* in common.ts; old page keys left unused on purpose (additive-only during parallel work). Tests: RecordClip.test.tsx (9, incl. denied mic and failed upload then retry), confusion tests rewritten for tap flow plus a failed-save-keeps-clip test, sound-models updated. SPEC 1.62 (12, 13, 17, changelog). make test: ruff, pytest 1460, tsc pass; vitest all 40 files pass (worker-start timeouts under load needed single-worker reruns).

Merged main (TASK-47/48/50/54/60/65); SPEC changelog entry renumbered 1.67 (coordinator renumbers). After merge: tsc ok; vitest --maxWorkers=1 --testTimeout=60000 on RecordClip, confusion, sound-models, intelligibility, words, styles, text, confusion-analysis: 8 files, 294 tests passed, no errors. Reviewer: PASS.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Parent mode now has one recorder control, web/src/parent/RecordClip.tsx, used for mix-up audio (ConfusionPage), word and sound models (WordsPage) and listener checks (IntelligibilityPage). It says whose voice it records, then runs start, stop, preview, save, record again and remove. Record again keeps the old clip until a new one is stopped; a failed upload keeps the clip and offers Try saving again; on the mix-up form the clip is sent with the entry and survives a failed save. Hold-to-record (lost to the mic prompt) and its CSS are gone; sound models no longer save on Stop. SPEC 12, 13, 17 and changelog updated. Verified: RecordClip.test.tsx (9 tests incl. refused mic and failed upload then retry), rewritten confusion tests incl. failed save keeps the clip, sound-models and intelligibility flows; make test (ruff, pytest 1460, tsc, vitest 40 files) before merge, touched files rerun after merging main. Follow-up: delete the now unused page text keys (parent.confusion.hold*, clipAria, removeClip; parent.wordsPage.stopSave/saving/recordAgain; parent.intelligibility.record/recordAgain/stop/recordingNow/saveRecording/savingRecording).
<!-- SECTION:FINAL_SUMMARY:END -->
