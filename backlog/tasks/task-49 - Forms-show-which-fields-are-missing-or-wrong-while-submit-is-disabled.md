---
id: TASK-49
title: Forms show which fields are missing or wrong while submit is disabled
status: To Do
assignee: []
created_date: '2026-11-11 16:14'
updated_date: '2026-11-11 16:42'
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
- [ ] #1 Every parent form whose submit can be disabled for invalid or missing input marks each field that blocks it (visible highlight plus a short message saying what is needed), not only the greyed button
- [ ] #2 Tapping or focusing the disabled submit area, or trying to submit, reveals the field messages; untouched fields are not flagged red on first load
- [ ] #3 Field messages are tied to their inputs for screen readers (aria-invalid and aria-describedby) and come from the text dictionary in both term sets
- [ ] #4 A submit disabled only because a request is in flight shows no field errors
- [ ] #5 Vitest covers at least the mix-up form, goal from lists and household words: blocked fields are named, and they clear once filled
- [ ] #6 Example values are no longer placeholders inside inputs: inputs start empty and a visible 'Example: ...' hint sits under the label, tied with aria-describedby (ConfusionPage QuickAdd, ChildForm, WordsPage and any other form using example placeholders), with a one-line explainer above the mix-up pair
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-11-11: AC added from the UX review synthesis item 1 (example words read as filled values).
<!-- SECTION:NOTES:END -->
