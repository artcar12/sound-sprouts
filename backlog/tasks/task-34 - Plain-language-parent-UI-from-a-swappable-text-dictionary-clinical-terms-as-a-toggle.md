---
id: TASK-34
title: >-
  Plain-language parent UI from a swappable text dictionary, clinical terms as a
  toggle
status: To Do
assignee: []
created_date: '2026-11-06 19:03'
labels:
  - frontend
  - ux
dependencies: []
ordinal: 34000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From the TASK-8 phone walkthrough (2026-11-06). The parent side reads like a tool for a trained SLP, not a parent using it cold. Example: after Close or Not yet, the optional "What did you hear?" panel lists error names (Velar fronting, Stopping, Gliding of liquids) that a parent can't map to what they heard. The same goes for levels (Isolation, Syllable), target kinds, approach names and the goal review screen. Today the UI text is not in one place: most strings are inline in components, a few label maps sit in web/src/reference.ts and web/src/parent/describe.tsx, and clinical names (processes, approaches, phonemes) come from content/*.yaml through the API. The user wants all user-facing wording in a dictionary that can be swapped at runtime, with plain language as the default and clinical terms behind a toggle. The engine, data model and stored ids stay clinical; only what the parent sees changes. Kid-mode text is in scope for the move to the dictionary but not for rewording. Related: TASK-31 (review badge setting) is another display setting; the two should share one settings place.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A written plan (dictionary format and location, how YAML-sourced names get plain and clinical forms, where the toggle lives, wording review approach) is agreed with the user before implementation
- [ ] #2 Every user-facing string in parent mode comes from the dictionary; none are left inline in components
- [ ] #3 Reference-data names and descriptions shown to parents (processes, approaches, levels, target kinds, phonemes) have a plain-language form and a clinical form
- [ ] #4 Plain language is the default; a toggle switches to clinical terms immediately, without a reload, and the choice persists
- [ ] #5 Plain-language labels for error types say what the parent would hear (for example says t for k, tat for cat)
- [ ] #6 A test fails if a dictionary key used in the UI is missing from either the plain or clinical set
- [ ] #7 SPEC.md describes the dictionary and the toggle, with a changelog entry
<!-- AC:END -->
