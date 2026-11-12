---
id: TASK-90
title: 'Settings rows: checkbox beside the setting name'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 19:06'
updated_date: '2026-11-12 01:55'
labels:
  - frontend
  - ux
dependencies: []
references:
  - .agent-runs/REVIEW-ux2-synthesis.md
priority: high
ordinal: 98000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review round 2 synthesis 2026-11-11 (.agent-runs/REVIEW-ux2-synthesis.md, item 8), from screenshots 36. Each checkbox is centred against a five-line paragraph, several lines below its own name. Files: parent/SettingsPage.tsx, styles.css label.check.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The checkbox aligns with the first line (the setting name)
- [x] #2 The name is bold and the long explanation sits under it or behind 'More about this'
- [x] #3 Tests cover the change; make test passes
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Add a SettingRow component in SettingsPage.tsx: label.check.setting with the control, a bold name and the explanation as a hint line under it; the control is named by the name only and described by the hint (aria-labelledby / aria-describedby).
2. Use it for the badges and walkthrough checkboxes and the style radios (the rows with an explanation); keep TASK-59 save status per field.
3. CSS: label.check.setting aligns to the top (align-items: flex-start) and nudges the 24px control to the centre of the first text line; .setting-name bold. New rules only, label.check itself untouched (TASK-83 owns control sizing).
4. Tests: settings.test.tsx (name/description structure, bold name class, save still works), styles.test.ts layout rule (top alignment).
5. SPEC changelog entry, ruff/tsc/vitest.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Added SettingRow in SettingsPage.tsx (label.check.setting): control, then .setting-text with a bold .setting-name and the explanation as .hint under it. The control gets aria-labelledby (name) and aria-describedby (explanation), so its accessible name is the setting name alone. Used for the badges and walkthrough checkboxes and the Look radios (radio group passed as group, since name is the visible name). Terms and retention radios have no explanation and keep the plain label.check row. TASK-59 per-field save status unchanged (still the sibling after the row).
CSS: new rules after .hint only; label.check itself untouched so TASK-83's control sizing merges cleanly. label.check.setting aligns to flex-start and the input gets margin-top calc((1.5rem - 24px) / 2) to centre the 24px control on the first 1.5rem line.
Tests: settings.test.tsx 'setting rows (TASK-90)' (structure, name-only accessible name, description, radio group intact, tap on explanation toggles and saves); styles.test.ts layout rule. tsc clean; settings, styles, text and 9 other settings-touching vitest files pass; ruff clean. Not checked visually in a browser. SPEC 1.83.

Review nits: US spelling in the CSS comment and SPEC entry; the nudge stays calc((1.5rem - 24px) / 2), not 1lh (on the input, lh is the input's own line-height 'normal', not the text's), with a comment and a styles.test assertion tying it to the :root line-height 1.5. TASK-83 (not on main yet) adds input[type=checkbox|radio] { margin: 0; 24px }: label.check.setting input (higher specificity) still sets margin-top, and this task adds no sizing, so nothing to drop. Trial merge with TASK-83's branch: styles.css merges cleanly, only the SPEC changelog conflicts.
Validation: tsc clean; make test: ruff check/format clean, pytest 1482 passed; web suite rerun single-worker (make's run had 10 worker start timeouts under load): 51 files, 871 tests passed, no Errors. Alignment checked through the stylesheet rule test, not visually in a browser.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Settings rows with an explanation (review labels and getting-started tips checkboxes, Look radios) now use a SettingRow: the control aligns to the first line beside a bold setting name, with the explanation under the name. The control's accessible name is the setting name, the explanation its description; the whole row stays the label and TASK-59 save status is unchanged. New CSS rules only (label.check.setting, .setting-text, .setting-name), so TASK-83's control sizing merges cleanly. SPEC 1.83. Verified by settings.test.tsx (structure, names, radio group, tap on explanation saves), styles.test.ts layout rule, tsc, ruff, pytest and the full vitest suite.
<!-- SECTION:FINAL_SUMMARY:END -->
