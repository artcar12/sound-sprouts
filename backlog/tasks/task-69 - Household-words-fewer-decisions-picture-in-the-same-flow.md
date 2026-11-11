---
id: TASK-69
title: 'Household words: fewer decisions, picture in the same flow'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-11 16:52'
updated_date: '2026-11-11 17:33'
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

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. AddWord: on a dictionary hit show the sounds as one line (useSoundsText) with a 'Change the sounds' button that opens the picker; assistant and manual routes open the picker as now (the parent must check or enter them).
2. PhonemePicker: mark each non-empty syllable with no vowel or more than one (class invalid, aria-describedby) and say which beat and why under the picker (.field-error, local; unify with TASK-49's hint pattern at merge). Save stays disabled.
3. Picture in the add form: a 'Picture' fieldset with the emoji or a photo file; a photo is uploaded to hw:<id> right after the word is saved. After saving, a status line says the word was added and, without a picture, that it can't appear in pictured practice yet. Rows without a picture say the same and get an Add a picture upload button.
4. Text: new keys in householdWords.ts and both term sets; needsVowel replaced by per-beat keys.
5. Vitest: dictionary hit collapsed and expandable, failed lookup (manual) open, bad syllable message and highlight, picture prompt (no picture: status and row note and upload; photo chosen: uploaded after save).
6. SPEC 5.4 Screen bullet and changelog entry; make test; commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implementation (HouseholdWords.tsx, text keys, styles.css, SPEC 5.4 and 1.62; WordsPage.tsx untouched):
- Collapsed sounds only on route dictionary with ipa: one line (useSoundsText) plus Change the sounds. Assistant and manual open the picker straight away, since the assistant route asks the parent to check the sounds (decision: 'needed' in AC #1).
- Bad syllable: each non-empty beat with 0 or 2+ vowels gets li.syllable.invalid (outlined in --error-ink) and a .field-error message naming the beat and the count, linked by aria-describedby. Save stays disabled. Kept local on purpose: TASK-49 brings a shared field-hint pattern, and the two should be unified at merge (swap the .field-error paragraphs for TASK-49's hint component if it has one).
- Picture in the add flow: a Picture fieldset (emoji or photo file) with a hint that a word without a picture can't appear in pictured practice yet. The photo is PUT to /pictures/hw:<id> right after the word saves; if that upload fails the word stays added, the form resets and the error shows. A status line after saving says the word is added and, without a picture, that it can't appear in pictured practice yet. Rows without a picture say so and get an Add picture upload (reuses parent.wordsPage.addPicture/uploadFor/uploading keys).
- Text: noPicture replaced by noPictureYet; needsVowel replaced by syllableNoVowel/syllableManyVowels in plain and clinical; new picture, pictureHint, photo, added, addedNoPicture keys.
- Vitest: dictionary hit collapsed then expandable, assistant open, manual entry with per-beat messages and highlight, clinical bad-syllable wording, photo uploaded after save, row upload for a word without a picture.
- Changelog took 1.62; parallel tasks may claim the same number, renumber at merge.
- The worktree had no web/node_modules; ran npm ci (Node 24) there.
<!-- SECTION:NOTES:END -->
