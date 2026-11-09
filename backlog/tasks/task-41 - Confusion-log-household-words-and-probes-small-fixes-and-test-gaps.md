---
id: TASK-41
title: 'Confusion log, household words and probes: small fixes and test gaps'
status: To Do
assignee: []
created_date: '2026-11-09 02:26'
labels:
  - follow-up
dependencies: []
priority: low
ordinal: 49000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Low findings left after the TASK-9, TASK-10, TASK-15 and TASK-16 reviews (all PASS or fixed in a later round). TASK-9 (range 502ef4c..0f35e55):
1. web/src/parent/ConfusionPage.tsx:174-185, SPEC 12 Recording: the hold button does not track which pointer started the hold (unlike web/src/kid/gate.tsx:35-60): a second finger pointerup or a secondary button ends the recording, and setPointerCapture has no try. Reuse the gate pointer ref and e.button check.
2. web/src/parent/ConfusionPage.tsx:34,40: onSaved and onDeleted rebuild the list from entries.data captured at action start, so a delete finishing during a save comes back. Use entries.reload() after save and delete.
3. web/src/text/plain.ts:57-59 and clinical.ts:57-59: term.confusionLog was inserted between a comment and term.soundInText, so two comments now sit above the wrong key.
4. web/src/text/parent/confusion.ts:33: parent.confusion.logOne "Log a mix-up" is common wording, so clinical terms read "Confusion log" with a "Log a mix-up" button. Consistent with SPEC 12; ask the owner whether a clinical form ("Log an entry") is wanted.
TASK-10 (final round PASS):
5. app/api/confusion.py:268-272 (stored_result), SPEC 6 (CONFUSION_ANALYSIS): the run still stores processes and substitutions in result though reads recount from labels, and SPEC 6 says result holds them. Stop storing them or reword SPEC 6 as a snapshot.
6. The whole confusion log goes to the LLM in one prompt with no chunking; a very long log could hit model limits. The child-page Mix-ups panel does not link to the analysis.
TASK-15:
7. tests/api/test_household_words.py:401-403: the comment says reactivating a target for a deleted word just drops the word, but the test only asserts the target is still archived. Reactivate it and assert a planned session has no hw: id for the deleted word (SPEC 5.4 delete rule).
8. evals/cases/transcription.yaml:19: the comment says t04 syllabifies as "pic . kle . ber" but the case is Snickerdoodle (s n ih k . axr . d uw . d ax l).
9. web/src/parent/HouseholdWords.tsx:25: VOWEL_IDS is a hand-copied list of the phonemes.yaml vowels with no test tying it to the reference data (tests/engine/test_cmudict.py does this on the backend).
TASK-16 round 2 nit:
10. probe_items_private sends words as a list and the interpolator joins with a comma and no space ("Pipkin,Mary Ann"). Use the common listOr/listSep helper in web/src/text/index.tsx.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 ConfusionPage hold ignores secondary pointers and buttons and wraps setPointerCapture in a try, with a vitest for a second finger and a thrown capture
- [ ] #2 Saving and deleting a confusion entry reload the list from the server; vitest for delete during save
- [ ] #3 The term.confusionLog entries and their comments are in the right order in both term sets
- [ ] #4 Owner decision on a clinical label for the Log a mix-up button is recorded; text changed or left with a note
- [ ] #5 CONFUSION_ANALYSIS result no longer stores recomputed processes and substitutions, or SPEC 6 calls them a snapshot
- [ ] #6 Confusion analysis chunks or caps an overlong log (with a test), and the child-page Mix-ups panel links to the analysis
- [ ] #7 A test reactivates a target whose household word was deleted and shows the planned session has no hw: id for it
- [ ] #8 The transcription.yaml t04 comment is corrected
- [ ] #9 A test ties VOWEL_IDS to the vowels in the reference data
- [ ] #10 probe_items_private joins words with a proper list separator in both term sets (vitest)
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Originating tasks: TASK-9 review Lows 1 to 4, TASK-10 review round 2 finding 5 and builder Outside the ticket, TASK-15 review Lows 1 to 3, TASK-16 review round 2 nit.
<!-- SECTION:NOTES:END -->
