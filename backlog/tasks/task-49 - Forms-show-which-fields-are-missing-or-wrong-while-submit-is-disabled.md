---
id: TASK-49
title: Forms show which fields are missing or wrong while submit is disabled
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:14'
updated_date: '2026-11-11 19:49'
labels:
  - frontend
  - ux
dependencies: []
priority: medium
ordinal: 57000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Parent forms disable their submit button until the input is valid, but don't say why. In the 2026-11-11 walkthrough the owner hit a greyed-out button and couldn't tell what was missing (example placeholders like 'cookie' / 'tootie' look like filled-in values). Forms with a condition-disabled submit include ConfusionPage, GoalFromText, GoalFromLists, GoalReview, HouseholdWords and ConfusionAnalysis in web/src/parent/, plus ChildForm, Settings and sign-in if they do the same.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Every parent form whose submit can be disabled for invalid or missing input marks each field that blocks it (visible highlight plus a short message saying what is needed), not only the greyed button
- [x] #2 Tapping or focusing the disabled submit area, or trying to submit, reveals the field messages; untouched fields are not flagged red on first load
- [x] #3 Field messages are tied to their inputs for screen readers (aria-invalid and aria-describedby) and come from the text dictionary in both term sets
- [x] #4 A submit disabled only because a request is in flight shows no field errors
- [x] #5 Vitest covers at least the mix-up form, goal from lists and household words: blocked fields are named, and they clear once filled
- [x] #6 Example values are no longer placeholders inside inputs: inputs start empty and a visible 'Example: ...' hint sits under the label, tied with aria-describedby (ConfusionPage QuickAdd, ChildForm, WordsPage and any other form using example placeholders), with a one-line explainer above the mix-up pair
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. New web/src/fieldHints.tsx: useFieldHints(blockers) hook. Blockers are an ordered map of field key to message (falsy = fine). Input-blocked submits use aria-disabled (still focusable and tappable) instead of disabled; real disabled stays only for a request in flight (AC4). Submit attempt (form submit, click, Enter) or focusing the blocked button reveals the messages; first blocked field gets focus. Messages hide again once nothing blocks, so a cleared form after save is not flagged. Inputs get id, aria-invalid, aria-describedby (error plus any example hint); groups (lists, pickers) get aria-describedby and a .field-invalid highlight (aria-invalid is not allowed on group roles). An ExampleHint piece renders 'Example: ...' under a label.
2. Text: new terms-neutral file text/parent/fieldHints.ts (keys parent.fieldHint.*) spread into common, so sibling branches editing per-screen files don't conflict; only additive.
3. CSS: button[aria-disabled=true] looks like a disabled button; select/textarea[aria-invalid] border; .field-invalid for groups.
4. Apply: ConfusionPage QuickAdd (meant, heard; example hints replace placeholders; one-line explainer above the pair), GoalFromText (paste box for Check, edited box for Send; LLM-off stays disabled with its banner), GoalFromLists (Make a draft: nothing picked, message on the sound or pattern select; TASK-55 will narrow the condition), GoalReview (Approve with no targets; unsaved-edit disable left to TASK-54), HouseholdWords (word for Find sounds, sounds picker for Save and Save the sounds), ConfusionAnalysis (Make a goal with nothing ticked), ChildForm and WordsPage (example placeholders to hints), plus other parent forms found with input-disabled submits: PrivacyPage delete household (password), IntelligibilityPage typed words (none or too many), ChildPage approach switch (archive confirm box). Settings and sign-in disable only while busy: no change.
5. Tests: helper unit test; update tests asserting .disabled on these buttons to aria-disabled; vitest for mix-up form, goal from lists, household words (named, cleared once filled).
6. SPEC: state the form rule (parent mode UI section) with a changelog entry. make test.

7. Revision: example lines sit right after the field's label element (outside it, so the field's name stays the label text) rather than inside the label.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-11-11: AC added from the UX review synthesis item 1 (example words read as filled values).

2026-11-11 implementer: web/src/fieldHints.tsx (useFieldHints, ExampleHint). Input-blocked submits are aria-disabled (focusable, tappable) instead of disabled; disabled only while busy. Submit attempt or focus on the held-back button reveals messages; submit attempt focuses the first blocked field; nothing flagged on first load; messages clear per field and the form forgets once unblocked. Covered: ConfusionPage QuickAdd (meant, heard, example lines, explainer), ConfusionAnalysis (Make a goal, nothing ticked), GoalFromText (Check: paste box; Send: edited box; LLM-off stays disabled), GoalFromLists (Make a draft, nothing in the goal), GoalReview (Approve with no targets; unsaved-edit disable left for TASK-54), HouseholdWords (Find the sounds, Add the word, Save the sounds), ChildForm and WordsPage (example placeholders to example lines), plus PrivacyPage household delete (password; form noValidate so the field message shows instead of the browser bubble), IntelligibilityPage typed words (none or over 100), ChildPage approach switch (archive confirm). Settings and sign-in only disable while busy: unchanged. RatePage (rater-facing, not a parent form) unchanged. Text: parent.fieldHint.* in text/parent/fieldHints.ts; two term-bearing keys in plain/clinical. Old placeholder keys parent.wordsPage.exampleIsolation/exampleSyllable now unused (left in place to keep text edits additive). Tests: new web/src/parent/field-hints.test.tsx (mix-up form, goal from lists, household words, hook busy/focus/reset); existing .disabled assertions on these buttons switched to aria-disabled. SPEC 3.3 and 5.4, changelog 1.62. Merge notes for TASK-53/54/55/48/56/52 in the coordinator's shared notes folder.

2026-11-11 review: US spelling fix (practise to practice). Merged main: GoalReview Approve now combines TASK-54 (save then approve; disabled only while saving or approving) with the no-targets field hint; SPEC 3.3 no longer lists unsaved edits as a plain-disabled case; changelog entry renumbered 1.67. Validation after merge: tsc clean; vitest field-hints, goals, confusion, confusion-analysis, household-words, children, data-rights, words, intelligibility, sound-models, terms, text, styles: 13 files, 367 tests passed, no errors. Before merge: make test ruff and pytest 1460 passed; full vitest 40 files, 607 tests passed.

2026-11-11 second merge of main (TASK-56/57/59/61/62/63/66/69): QuickAdd keeps TASK-66's RecordClip with the TASK-49 hints; household-word picker keeps TASK-69's live per-beat vowel messages, and the TASK-49 sounds hint now only adds the empty case on a save attempt (blocker text for a bad beat reuses TASK-69's syllableNoVowel/ManyVowels, needsVowel is gone in main); picker aria-describedby names the bad beats when there are any. SPEC changelog entry renumbered 1.75. tsc clean; touched vitest 13 files, 370 tests passed, no errors.

2026-11-11 merge of batch2 (TASK-51/52/53/55/64/67): goal from lists now holds Make a draft back only when the goal is empty and nothing is chosen (TASK-55 takes the current selection), message 'Choose what to practice first.'; the 'Press Add' key is gone. QuickAdd keeps TASK-53's next-step focus with the hints; ConfusionAnalysis keeps TASK-64's preticked line; GoalFromText keeps TASK-67's leave guard. goals.test 'keeps the draft button off' now checks aria-disabled. SPEC entry renumbered 1.80. tsc clean; 13 touched vitest files passed (498 of 499 first run, the one TASK-55 .disabled assertion fixed and rerun: goals and field-hints 21 passed), no errors.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Parent forms now say which fields hold their submit back. New useFieldHints helper (web/src/fieldHints.tsx): input-blocked submits are aria-disabled (focusable, tappable), real disabled only while a request runs; a submit attempt or focus on the button shows a message under each blocking field (aria-invalid plus aria-describedby, or a field-invalid highlight for lists and pickers), focusing the first; nothing flagged on first load; messages clear as fields fill. Example values moved from placeholders to visible Example lines (mix-up quick-add with an explainer, ChildForm interests, WordsPage). Applied to mix-up quick-add, pattern analysis, paste goals, goal from lists, goal review, household words, household delete, typed check words and the approach switch. Text in parent.fieldHint.* (term-bearing keys in both term sets); SPEC 3.3, 5.4, changelog 1.67. Verified by vitest (new field-hints.test.tsx covering the mix-up form, goal from lists, household words and the hook's busy, focus and reset rules; updated existing tests), tsc, ruff and pytest.
<!-- SECTION:FINAL_SUMMARY:END -->
