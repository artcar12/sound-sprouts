---
id: TASK-31
title: 'Setting to hide SLP review badges, off by default'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-06 18:52'
updated_date: '2026-11-07 00:06'
labels:
  - frontend
  - ux
dependencies: []
ordinal: 31000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The Unreviewed badge (ReviewBadge in web/src/ui.tsx) appears next to nearly every approach, process and norm, because none of the seed reference data has had SLP review yet (TASK-26). For a parent using the app day to day it is noise. SPEC.md section 1 currently says unreviewed entries are labeled in the app, so this changes the spec: the label becomes an opt-in setting.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A household setting turns the review badges (Unreviewed and SLP changed) on or off
- [x] #2 The setting defaults to off for new and existing households
- [x] #3 With it off no review badges show anywhere in parent mode; with it on they show as today
- [x] #4 SPEC.md is updated to describe the setting and its default, with a changelog entry
- [x] #5 Tests cover both states and the default
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Tests first: pytest for default off, PATCH, validation, household isolation (sweep + explicit), migration on an existing household; vitest for badges hidden by default, shown when on, toggle applies without reload.
2. Backend: Household.display_settings JSON column (NOT NULL, server default '{}') + Alembic migration; app/display_settings.py with typed DisplaySettings (show_review_badges: bool = False) and DisplaySettingsPatch; GET/PATCH /api/households/{id}/display-settings via HouseholdDep.
3. Frontend: HouseholdProvider loads display settings once per household after sign-in, exposes them and an update function through context; ReviewBadge returns null unless show_review_badges; new /parent/settings screen in parent nav with the toggle.
4. SPEC 1.17: section 1/2 clinical review row, section 6 HOUSEHOLD.display_settings + note, section 18 mention, changelog.
5. make types, make test, commit with task file.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Display settings shape (for TASK-34 and TASK-35 to extend):
- Storage: new column Household.display_settings (JSON, NOT NULL, server default '{}'), migration b31d5e7a9c40. Kept apart from the older untyped Household.settings blob so this one has a single typed owner. A missing key reads as its default, so adding a key needs no migration and existing households get the default.
- Schema: app/display_settings.py. DisplaySettings (full object, extra=ignore so retired keys never break reads) and DisplaySettingsPatch (extra=forbid, each field '<type> | SkipJsonSchema[None] = None', nulls refused by a '*' validator, so OpenAPI/TS types are optional non-null). apply_display_patch merges model_dump(exclude_unset=True).
- API: GET and PATCH /api/households/{household_id}/display-settings (operation ids getDisplaySettings / updateDisplaySettings) through HouseholdDep, so other households get 404; the isolation sweep in tests/api/test_isolation.py covers both automatically. PATCH returns the whole object.
- Frontend: HouseholdProvider (web/src/session.tsx) loads the settings once per household alongside the reference data, blocks with the same retry screen if either fails, and exposes display + updateDisplay(patch) on useHousehold(); useDisplaySettings() reads them anywhere (defaults outside a household). updateDisplay stores the PATCH response in context, so every screen re-renders with the new value, no reload. Settings screen: web/src/parent/SettingsPage.tsx at /parent/settings, in the parent nav; it has a Display section, one control per key.
- To add a key: field with default on DisplaySettings, optional field on DisplaySettingsPatch, make types, a control on SettingsPage, read it with useDisplaySettings(), and extend the default in signedInRoutes (web/src/test/render.tsx) and the DEFAULT_DISPLAY constant in session.tsx.
Decisions:
- ReviewBadge itself checks the setting, so every badge in parent mode (RefLabel, FlagView, ChildForm, GoalReview, describe.tsx) follows it with no per-call-site changes.
- The setting applies to every member of the household (spec decision: household-level). Both owner and member may change it, like the redaction list.
- A failed load of the settings blocks parent mode with a retry, same as the reference data, rather than silently falling back to defaults that may not match what the household chose.
- Existing vitest badge assertions (goals.test, children.test) now opt in with badgesOn().
- SPEC: the Unreviewed-label sentence is in section 2 (Decisions, Clinical review row), not section 1; changed there, in 5 and in 6.

Validation: make test green (ruff All checks passed; 818 pytest passed; tsc clean; vitest 12 files / 86 tests passed). make types regenerated schema.d.ts with the two display-settings operations and schemas. New tests: tests/api/test_display_settings.py (default off, PATCH on/off, empty patch, 422 on unknown key/bad value/null, CSRF, per-household + cross-household 404, retired keys ignored, migration upgrade/downgrade on an existing household); web/src/parent/settings.test.tsx (hidden by default, shown when on, nav link, toggle applies on client-side navigation with one settings fetch, save failure keeps value, load failure retry).

Review round 1 fix: three screens appended " (unreviewed)" as plain text in select options (ChildForm approach, GoalFromLists pattern and sound, ChildPage approach switch), bypassing ReviewBadge, so the label still showed with the setting off. Added useReviewSuffix() in web/src/ui.tsx next to ReviewBadge: it reads useDisplaySettings() and returns " (unreviewed)" only for an unreviewed entry while show_review_badges is on; all four options use it. Rule for later call sites: rendered review status goes through ReviewBadge, or useReviewSuffix where only text fits. Swept web/src for other review-status text (unreviewed, SLP changed, review_status/review.status/note): none outside these two helpers, apart from the Settings screen's own description of the toggle. New web/src/parent/review-labels.test.tsx: each of the four options unlabelled by default and labelled with badgesOn(). make test green (818 pytest, 13 files / 94 vitest, tsc clean); make types no diff.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Added a household display-settings object (Household.display_settings JSON column, migration b31d5e7a9c40, typed DisplaySettings/DisplaySettingsPatch in app/display_settings.py, GET/PATCH /api/households/{id}/display-settings) with show_review_badges default false. ReviewBadge renders only when it is on; a new parent Settings screen (/parent/settings, in the nav) toggles it and the change applies at once through the household context. SPEC 1.17 updates sections 2, 5 and 6. Verified with make test (818 pytest, 86 vitest) and make types.
<!-- SECTION:FINAL_SUMMARY:END -->
