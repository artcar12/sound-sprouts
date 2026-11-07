---
id: TASK-35.2
title: Selectable styles and the Settings picker (TASK-35b)
status: To Do
assignee: []
created_date: '2026-11-07 19:33'
labels:
  - frontend
  - backend
  - design
dependencies:
  - TASK-35.1
parent_task_id: TASK-35
type: feature
ordinal: 43000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Second step of TASK-35 (read its implementation plan first; the owner has approved it as proposed). TASK-35.1 ships the warm soft default on :root tokens and a stylesheet that already honours a data-style attribute on the root element. Parents differ in taste: some will want something brighter, some something quieter, and some the plainer look the app has today. This ticket adds the other styles from the plan as token override blocks and lets the parent pick one per household in Settings, next to the other display settings (SPEC 6, TASK-31 pattern: Household.display_settings JSON, app/display_settings.py, GET/PATCH /api/households/{id}/display-settings, HouseholdProvider and updateDisplay in web/src/session.tsx, web/src/parent/SettingsPage.tsx). Kid mode's child-facing look is not restyled. Screenshots follow TASK-35 plan step 7 (installed Chrome driven from a scratch folder, throwaway database, made-up data; never the repo's sound-sprouts.db). This builder also closes TASK-35.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 styles.css has :root[data-style="playful"], :root[data-style="calm"] and :root[data-style="plain"] blocks of token overrides only (no component rules), as described in TASK-35 plan step 4; soft is the :root default and a missing or unknown attribute shows soft
- [ ] #2 Household display settings gain style: one of soft, playful, calm, plain, default soft; a missing key reads as soft with no migration; a stored unknown value reads as soft; a PATCH changes only the keys sent and refuses an unknown value or null (422); make types regenerates web/src/api/schema.d.ts; DEFAULT_DISPLAY in web/src/session.tsx and web/src/test/render.tsx include it
- [ ] #3 HouseholdProvider sets data-style on document.documentElement from the household's style when settings load and whenever they change, and removes it when it unmounts, so a choice applies at once on every screen with no reload
- [ ] #4 Settings, Display section, has a Look choice of the four styles (radios with a one-line hint each, like the terms control); choosing one PATCHes {style} and the page restyles at once; the choice persists across reloads and devices
- [ ] #5 All new wording is dictionary keys (parent.settings.style* in web/src/text/common.ts), none inline; text.test.tsx passes
- [ ] #6 Every style passes web/src/styles.test.ts from TASK-35.1 (AA contrast pairs, 44px --tap, distinct error/warn/info hues, accent apart from error and warn, no literals); the suite checks each data-style block by name so a missing or extra style fails
- [ ] #7 After screenshots of the child page, a goal review and kid-mode scoring in each style at 390x844 and 1280x800 are saved under the coordinator notes folder task35-shots/ and listed in this ticket's notes, with anything that looked wrong fixed or recorded
- [ ] #8 Tests: pytest in tests/api/test_display_settings.py for the style default, a missing key, a stored unknown value read as soft, patching it alone, and 422 on an unknown value and on null; vitest for the Settings picker (reflects the key, PATCHes {style}) and HouseholdProvider setting data-style at load, after a change and clearing it on unmount (in the settings suite or a new web/src/parent/style.test.tsx); make test passes
- [ ] #9 SPEC section 6 lists the style key and its values, section 3.2 lists the four styles and what each changes, version bumped with a changelog entry
- [ ] #10 TASK-35 is closed: each parent AC verified against main with make test green, noted in TASK-35 with where it is met, parent ACs checked, a final summary written and TASK-35 set Done
<!-- AC:END -->
