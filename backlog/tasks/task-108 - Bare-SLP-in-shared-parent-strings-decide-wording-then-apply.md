---
id: TASK-108
title: 'Bare SLP in shared parent strings: decide wording, then apply'
status: To Do
assignee: []
created_date: '2026-11-12 01:03'
labels:
  - frontend
  - ux
  - wording
dependencies: []
priority: low
ordinal: 116000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-57 spelled out SLP, IEP/IFSP and motor planning in the everyday term set and on the paste-goals screen, but left the acronym in strings shared by both term sets, because changing them also changes clinical wording and touched many files owned by parallel tasks. Remaining uses: common.ts review labels (review.changed 'SLP changed', review.unreviewed hint, review.changedTitle/changedTitleNote), parent.settings.badges 'Show SLP review labels' and its hint, the terms hint; childPage.goalSource.slp_text and childPage.pasteSlpGoals 'Paste SLP goals'; confusion.analysis.slpAria; childForm.nicknamesHint; three goalReview strings; privacyPage intro, kinds hint and kindSlp; the walkthrough goals step; goalFromText.namesHint and .paste. Parents who don't know the acronym meet it on these screens. The owner picks the wording before any change, since it affects both term sets.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Owner has approved the replacement wording (or chosen to keep the acronym) for each listed string, recorded in the task notes
- [ ] #2 Approved strings are changed, moved to the term sets where everyday and clinical should differ; clinical terms still say SLP where it was approved to stay
- [ ] #3 Tests asserting the old wording are updated; tsc and the touched vitest files pass
<!-- AC:END -->
