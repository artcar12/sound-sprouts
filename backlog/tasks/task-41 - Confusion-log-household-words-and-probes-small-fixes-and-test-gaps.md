---
id: TASK-41
title: 'Confusion log, household words and probes: small fixes and test gaps'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-09 02:26'
updated_date: '2026-11-09 20:56'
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
- [x] #1 ConfusionPage hold ignores secondary pointers and buttons and wraps setPointerCapture in a try, with a vitest for a second finger and a thrown capture
- [x] #2 Saving and deleting a confusion entry reload the list from the server; vitest for delete during save
- [x] #3 The term.confusionLog entries and their comments are in the right order in both term sets
- [x] #4 Owner decision on a clinical label for the Log a mix-up button is recorded; text changed or left with a note
- [x] #5 CONFUSION_ANALYSIS result no longer stores recomputed processes and substitutions, or SPEC 6 calls them a snapshot
- [x] #6 Confusion analysis chunks or caps an overlong log (with a test), and the child-page Mix-ups panel links to the analysis
- [x] #7 A test reactivates a target whose household word was deleted and shows the planned session has no hw: id for it
- [x] #8 The transcription.yaml t04 comment is corrected
- [x] #9 A test ties VOWEL_IDS to the vowels in the reference data
- [x] #10 probe_items_private joins words with a proper list separator in both term sets (vitest)
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Tests first: vitest for the hold (second finger, secondary button, throwing setPointerCapture), delete during save, the child-page link to the analysis, probe_items_private joined as a list in both term sets, VOWEL_IDS against content/phonemes.yaml; pytest for chunked analysis (several calls, labels merged, a failing chunk stores nothing), the stored result without processes/substitutions, the deleted household word on a reactivated target.
2. ConfusionPage: the hold tracks its pointer like gate.tsx (primary button only, capture in a try, lost capture and leave), list reloads from the server after save and delete.
3. term.confusionLog moved below its own comment in plain.ts and clinical.ts; decide #4 (clinical label).
4. app/api/confusion.py: store result without processes and substitutions (reads recount from labels); send the log to the LLM in chunks of ENTRIES_PER_CALL with the chunk-local indexes merged; SPEC 6 and 12 updated, changelog 1.54.
5. Child-page Mix-ups panel links to the analysis panel (#patterns anchor).
6. transcription.yaml t04 comment; serverVars joins words with listAnd.
7. make types, make test, commit, finalize.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Originating tasks: TASK-9 review Lows 1 to 4, TASK-10 review round 2 finding 5 and builder Outside the ticket, TASK-15 review Lows 1 to 3, TASK-16 review round 2 nit.

Decisions:
- #4 (delegated by the owner): clinical terms get their own label, "Log an entry"; everyday terms keep "Log a mix-up". parent.confusion.logOne moved from text/parent/confusion.ts into plain.ts and clinical.ts beside term.confusionLog, so the clinical child page no longer reads "Confusion log" over a "Log a mix-up" button. SPEC 12 names both.
- #5: stop storing. CONFUSION_ANALYSIS.result now holds labels, unmapped_words, inconsistent_words, min_heard_forms and mention_to_slp (StoredResult); processes and substitutions are counted from the labels on every read (AnalysisResult), as reads already did. Rows stored before 1.54 keep their copy and reads ignore it (pydantic ignores extra keys). No migration: the column is JSON and nothing read the stored counts. SPEC 6 updated.
- #6: chunk rather than cap, since SPEC 12 says the analysis reads every entry (no cap). ENTRIES_PER_CALL = 100 in app/api/confusion.py; each chunk is numbered from 0 and merged back by offset; a stray index outside a chunk is ignored (never lands on another chunk's entry); any chunk failing fails the run and stores nothing. The child page's Mix-ups panel links to the analysis panel (its title, /parent/children/<id>/confusion#patterns, scrolled into view on load) next to See all, shown once there are entries.
- #10: serverVars joins a words list with common.listAnd ("Pipkin and Mary Ann"). Generic list params were already joined with listSep (", ") since TASK-34.4, so the review's "Pipkin,Mary Ann" was already gone; the and-list is the proper separator the AC asks for.
- #1: the record button mirrors HoldButton in kid/gate.tsx (pointer ref, primary button only, capture in a try, pointerleave ends the hold only when not captured, lostpointercapture clears the flag).
- #2: ConfusionPage passes entries.reload to QuickAdd and EntryList; useLoad drops the stale response when two reloads overlap.
Validation: make test run 1 green (578 vitest; pytest summary not captured), run 2 pytest 1435 passed and vitest failed only the known children.test.tsx flake, run 3 fully green (ruff, 1435 pytest, tsc, 578 vitest). New confusion vitests fail against the old ConfusionPage (checked). make types left schema.d.ts and serverCodes.ts unchanged.

Committed as acce6fe.

Fix round 1 (d4290d6): confusion.test.tsx gains a stubbed-setPointerCapture test covering the captured branch (pointerleave while captured keeps recording; lostpointercapture then pointerleave ends it); it fails with leave ignoring capture and with lost capture not clearing the flag. SPEC 20 lists the TASK-41 tests and the 1.54 changelog line says New tests listed in 20. make test passed first run: ruff clean, pytest 1435, tsc, vitest 579.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Confusion page hold follows only its starting pointer (capture in a try), the list reloads after save and delete, term.confusionLog sits under its own comment, clinical button reads Log an entry, CONFUSION_ANALYSIS result no longer stores counts, the analysis sends the log in chunks of 100, the child page links to the analysis, plus a reactivation test for a deleted household word, the t04 comment, a VOWEL_IDS test against phonemes.yaml and an and-list for probe_items_private. SPEC 1.54. Verified with make test (ruff, 1435 pytest, tsc, 578 vitest).
<!-- SECTION:FINAL_SUMMARY:END -->
