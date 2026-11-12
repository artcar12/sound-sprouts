---
id: TASK-107
title: Remove text keys left unused by the shared recorder
status: To Do
assignee: []
created_date: '2026-11-12 01:03'
labels:
  - frontend
  - cleanup
dependencies: []
priority: low
ordinal: 115000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-66 replaced the three page recorders (HoldToRecord, Recorder, RecordProbe) with RecordClip and its parent.recorder.* keys. The old page keys were left in place on purpose so parallel tasks would not conflict on the text files; that work has merged, so they are dead strings in both term sets now. Candidates named at the time: parent.confusion.hold*, clipAria, removeClip; parent.wordsPage.stopSave, saving, recordAgain; parent.intelligibility.record, recordAgain, stop, recordingNow, saveRecording, savingRecording. Check each is truly unused before deleting; another task may have reused one.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Every text key that nothing in web/src references any more after TASK-66 is removed from the text files (common and both term sets)
- [ ] #2 No key still referenced by the app is removed; the text dictionary key test passes
- [ ] #3 tsc and the text, confusion, sound-models, intelligibility and words vitest files pass
<!-- AC:END -->
