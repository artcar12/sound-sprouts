---
id: TASK-9
title: Confusion log quick-add
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:29'
updated_date: '2026-11-07 21:00'
labels: []
milestone: m-1
dependencies: []
references:
  - docs/SPEC.md
ordinal: 9000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Phone-first capture of real-life misunderstandings (SPEC.md section 12): meant, sounded like, optional hold-to-record, child preselected, one tap to save.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A parent can log an entry with meant, sounded-like and optional audio in a few seconds on a phone, with the child preselected and timestamp automatic
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. API app/api/confusion.py: GET/POST /children/{child_id}/confusion (multipart meant, heard, optional audio file stored as confusion_audio media), DELETE /confusion/{entry_id}; household isolation via ChildDep/load_child; table already exists in the initial migration, so no migration.
2. Child delete also removes confusion audio files.
3. pytest tests/api/test_confusion.py; World gains a confusion entry with audio so isolation, login and CSRF sweeps cover the new routes; media authorization of the audio key.
4. Web: /parent/children/:id/confusion quick-add page (meant, sounded like, hold to record, one Save), recent list with play and delete; child page section with the newest entries and a Log a mix-up button. Wording in web/src/text/parent/confusion.ts.
5. vitest web/src/parent/confusion.test.tsx.
6. SPEC 1.29 (12, 6 notes), make types, make test, commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions: (1) No migration: confusion_entry and the confusion_audio media kind were already in the initial schema. (2) Create is one multipart request (meant, heard, optional file) so saving is one tap; meant/heard trimmed, 1 to 80 chars (a word or short phrase). (3) List newest first with limit 1..500, default 100; no cursor paging (TASK-10 can read the table directly). (4) Delete added (DELETE /api/confusion/{entry_id}) and child delete now removes confusion recordings too: SPEC 18 says the parent can remove their data and recordings are COPPA-sensitive. (5) Hold-to-record, not tap-toggle like Words & pictures: pointer or Space/Enter held; a release before the mic starts (first-use permission prompt) keeps nothing and shows a hint. The clip waits client-side until Save and can be played or removed. (6) The log is named by a term key: Mix-ups (plain), Confusion log (clinical); the rest of the wording is common (parent.confusion.*). (7) Child page panel shows the 3 newest entries read-only plus Log a mix-up; full list with delete on /parent/children/:id/confusion. SPEC 1.29 records all of this (12, 6).

Validation: make test green (ruff clean, pytest 891 passed, tsc clean, vitest 21 files / 361 tests). First run failed once in children.test.tsx 'refuses an inverted range' (timing, child form, untouched here); passed on rerun. New: tests/api/test_confusion.py (11), World logs an entry with audio so isolation/login/CSRF sweeps cover the 3 routes, media isolation sweep covers the audio key; web/src/parent/confusion.test.tsx (9).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Confusion log quick-add: GET/POST /api/children/{child_id}/confusion and DELETE /api/confusion/{entry_id} (household-isolated, CSRF, validated, audio as confusion_audio household media), a phone-first quick-add page with hold-to-record and one-tap Save, a recent-entries list with play and delete, and a child-page panel. SPEC 1.29. Verified with pytest (create/list/delete/validation/isolation/CSRF/media) and vitest (preselected child, save with and without audio, list, delete); make test green.
<!-- SECTION:FINAL_SUMMARY:END -->
