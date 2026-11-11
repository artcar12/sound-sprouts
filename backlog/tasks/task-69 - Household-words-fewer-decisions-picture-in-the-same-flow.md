---
id: TASK-69
title: 'Household words: fewer decisions, picture in the same flow'
status: To Do
assignee: []
created_date: '2026-11-11 16:52'
labels:
  - frontend
  - ux
dependencies: []
priority: low
ordinal: 77000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 19). Adding a household word always shows the sound-by-sound editor even after a dictionary hit, the one-vowel-per-syllable rule is enforced only by a disabled Save, and a word saved without a picture silently never appears in pictured practice.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The sound editor stays collapsed when lookup succeeds and opens only when needed or asked for
- [ ] #2 A syllable that breaks the vowel rule is highlighted with a message (consistent with TASK-49)
- [ ] #3 Adding a picture is part of the add flow, and a word without one says it can't appear in pictured practice yet
- [ ] #4 Vitest covers dictionary hit, failed lookup, bad syllable and picture prompt
<!-- AC:END -->
