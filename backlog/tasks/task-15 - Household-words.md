---
id: TASK-15
title: Household words
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:29'
updated_date: '2026-11-08 03:41'
labels: []
milestone: m-1
dependencies: []
references:
  - docs/SPEC.md
ordinal: 15000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Parents add their own words (SPEC.md section 5.4): CMUdict transcription with an LLM or manual fallback, stored per household and treated like seed words for theming and pair derivation.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A parent can add a word; IPA comes from CMUdict or the fallback; household words (hw:<id>) appear in word lists and pair derivation like seed words and are invisible to other households
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Tests first: tests/api/test_household_words.py (add via bank duplicate, CMUdict fixture via CMUDICT_PATH, LLM via replay client, manual with bad ids refused; edit; delete rules; cross-household 404 and invisibility; unpicturable listing), engine tests (hw word in pair derivation with a seed word, word lists, listening and say-it rounds, interest theming, other household's bank/pairs/integrity), eval case for the new transcription task, component tests for the add form, picker, edit and delete.
2. Migration: household_word gains ipa_source (dictionary|parent) and deleted_at (soft delete keeps hw: ids valid for history); upgrade/downgrade tested on an existing row.
3. API in app/api/household_words.py: list, transcription preview (bank duplicate -> CMUdict -> LLM when configured with a key and the word passes the household redactors -> manual), add, PATCH ipa/categories/min_age_months, DELETE (409 while in a live target's word list or a draft; hard delete when unreferenced, soft delete otherwise; picture and recordings removed). Codes in app/messages.py.
4. LLM task 'transcription' (app/llm/tasks.py, schemas.py), per-task model override, eval cases/transcription.yaml + handwritten recordings, scoring in app/llm/evaluate.py.
5. Parent UI: Household words panel on WordsPage with add form, route wording, phoneme picker with syllable breaks, edit and delete; plain and clinical keys.
6. SPEC 5.4, 6, 16, 22 and changelog 1.37; make types; make test; commit with the task file.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions:
- Delete rule: 409 household_word_in_use while an active target's word list or a draft goal names the word. Otherwise pictures and recordings go; the row is hard deleted when nothing names it, else soft deleted with deleted_at so hw:<id> stays valid for history, the startup integrity check and late attempt batches. Mastered or archived targets do not block.
- New column ipa_source (dictionary | parent) and deleted_at, migration c4e8a1f2b7d6, tested up and down on an existing row.
- LLM route runs only when the LLM is configured and LLM_API_KEY is set, and only for words no household redactor changes (child names, nicknames, redaction list): a private word is never sent. Provider failures or replies that never validate fall back to manual quietly (warning logged).
- Saving without ipa only takes the dictionary transcription; an assistant suggestion is stored only after the parent sees and submits it.
- Duplicate check normalises like the confusion log (case and punctuation), against seed words and live household words.
- Spelling is fixed after add (delete and re-add); PATCH covers ipa, categories, min_age_months, picture_key.
- Picture is an emoji key or empty; photos use the existing picture upload route with hw:<id>. No picture means unpicturable, listed with seed words needing one.
- Explicit Find the sounds button instead of a debounce, so typing never triggers an LLM call per pause.
- Vowel labels with example words are term keys (term.vowel.*, term.vowelShort.*) in both term sets.
- Per-task model override LLM_MODEL_TRANSCRIPTION.
Validation: make test green (ruff, ruff format, 1085 pytest, tsc, 400 vitest); make llm-eval REPLAY covered by tests/llm/test_eval.py (4 transcription cases).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Household words (SPEC 5.4, 1.37): household-scoped list, preview, add, edit and delete routes; resolution bank duplicate, CMUdict at CMUDICT_PATH, new LLM task transcription (key and privacy gated, silent fallback), manual phoneme picker with syllable breaks; ipa_source and soft delete columns with migration; words-page panel in plain and clinical terms; transcription eval cases with hand-written replay. Verified with make test (1085 pytest incl. API, isolation, migration and engine tests for pairs, word lists, rounds, theming and cross-household invisibility; 400 vitest incl. 7 panel tests).
<!-- SECTION:FINAL_SUMMARY:END -->
