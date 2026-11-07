---
id: TASK-35.2
title: Selectable styles and the Settings picker (TASK-35b)
status: Done
assignee:
  - '@claude'
created_date: '2026-11-07 19:33'
updated_date: '2026-11-07 20:39'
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
- [x] #1 styles.css has :root[data-style="playful"], :root[data-style="calm"] and :root[data-style="plain"] blocks of token overrides only (no component rules), as described in TASK-35 plan step 4; soft is the :root default and a missing or unknown attribute shows soft
- [x] #2 Household display settings gain style: one of soft, playful, calm, plain, default soft; a missing key reads as soft with no migration; a stored unknown value reads as soft; a PATCH changes only the keys sent and refuses an unknown value or null (422); make types regenerates web/src/api/schema.d.ts; DEFAULT_DISPLAY in web/src/session.tsx and web/src/test/render.tsx include it
- [x] #3 HouseholdProvider sets data-style on document.documentElement from the household's style when settings load and whenever they change, and removes it when it unmounts, so a choice applies at once on every screen with no reload
- [x] #4 Settings, Display section, has a Look choice of the four styles (radios with a one-line hint each, like the terms control); choosing one PATCHes {style} and the page restyles at once; the choice persists across reloads and devices
- [x] #5 All new wording is dictionary keys (parent.settings.style* in web/src/text/common.ts), none inline; text.test.tsx passes
- [x] #6 Every style passes web/src/styles.test.ts from TASK-35.1 (AA contrast pairs, 44px --tap, distinct error/warn/info hues, accent apart from error and warn, no literals); the suite checks each data-style block by name so a missing or extra style fails
- [x] #7 After screenshots of the child page, a goal review and kid-mode scoring in each style at 390x844 and 1280x800 are saved under the coordinator notes folder task35-shots/ and listed in this ticket's notes, with anything that looked wrong fixed or recorded
- [x] #8 Tests: pytest in tests/api/test_display_settings.py for the style default, a missing key, a stored unknown value read as soft, patching it alone, and 422 on an unknown value and on null; vitest for the Settings picker (reflects the key, PATCHes {style}) and HouseholdProvider setting data-style at load, after a change and clearing it on unmount (in the settings suite or a new web/src/parent/style.test.tsx); make test passes
- [x] #9 SPEC section 6 lists the style key and its values, section 3.2 lists the four styles and what each changes, version bumped with a changelog entry
- [x] #10 TASK-35 is closed: each parent AC verified against main with make test green, noted in TASK-35 with where it is met, parent ACs checked, a final summary written and TASK-35 set Done
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Tests first: pytest style cases in tests/api/test_display_settings.py; styles.test.ts by-name check (exactly soft, playful, calm, plain); new web/src/parent/style.test.tsx (picker reflects key, PATCHes {style}, provider sets data-style at load, after change, clears on unmount).
2. styles.css: :root[data-style=playful|calm|plain] token-override blocks per TASK-35 plan step 4, nudging values only where the contrast/hue suite requires (noted).
3. app/display_settings.py: Style Literal, field default soft, stored unknown read as soft (before-validator), optional on the patch; make types; DEFAULT_DISPLAY in session.tsx and test/render.tsx.
4. HouseholdProvider effect on document.documentElement.dataset.style, cleanup removes it.
5. SettingsPage Look fieldset, four radios each with a one-line hint; keys parent.settings.style* in common.ts.
6. SPEC 3.2 (four styles), 6 (style key), v1.28 + changelog.
7. make test, commit with backlog files.
8. Screenshots per style (child page, goal review, kid scoring at 390 and 1280) into task35-shots/<screen>-<width>-<style>.png using the 35.1 method.
9. Verify TASK-35 ACs, close parent.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Style blocks (web/src/styles.css, after :root): playful, calm, plain, token overrides only, values per TASK-35 plan step 4 with these choices and nudges:
- New token --radius-field (inputs, selects, text areas) on :root = var(--radius-control). Playful's --radius-control 999px makes buttons and nav links pills; without this the text areas and selects would be pills too. Playful sets --radius-field 16px. The input rule now reads --radius-field (the only rule change).
- Playful: --bg #fff7ec, --panel-tint #fdecd9, --line #f0dfc8, --accent #6447b8, --accent-soft #ece6fa, --focus #7a5fd0, --radius 24px, --radius-control 999px, --radius-sm 14px, larger shadows, --heading-weight 800. Panel stays soft's #fffdf9.
- Calm: --bg #f2f5f4, --panel #fbfcfc, --panel-tint #e9efee, cool ink/muted/line/field-line, --accent #2d6a6e, --accent-soft #e1eeee, --focus #4a8a8e, glass and scrim in calm tones, lower-saturation state bgs (same hues, inks and lines kept), --radius 16px, --radius-control 12px, faint shadows.
- Plain: pre-TASK-35 palette (--bg #f7f8f4, --panel #fff, --ink #1f2a1f, --muted #5b6659, --line #d9ded4, --accent #2f7d4f), system-ui font stack, --panel-border var(--line), --shadow-sm/--shadow none, --radius 12px, --radius-control 10px, --radius-sm 8px, --gap 12px, --pad 12px 16px. Nudge: --accent-soft #e3f0e7 failed --accent on --accent-soft (4.29:1), now #edf5ef (4.5+). States keep soft's values (they pass).
- styles.test.ts: new test that the :root[data-style] blocks are exactly STYLE_IDS minus soft (exported from web/src/session.tsx, which tsc ties to the API's style type), outside media, and that no other selector mentions data-style. Suite now 178 tests (every pair, hue and --tap check per style), kid-mode cascade suite still passes.
Backend: app/display_settings.py Style Literal, DisplaySettings.style default soft with a before-validator that reads any unknown stored value (incl. null) as soft; optional on DisplaySettingsPatch (Literal + the not-null validator give 422). make types run.
Frontend: HouseholdProvider effect sets document.documentElement.dataset.style from the active household's settings (soft included, explicit) and deletes it on cleanup (unmount, sign-out, household switch while loading). Settings, Display: Look fieldset with an intro hint and four radios, each name + one-line hint; keys parent.settings.style, .styleIntro, .styleName.<id>, .styleHint.<id> as template families registered in text.test.tsx (STYLE_SET satisfies Record<DisplaySettings["style"], true>).
Tests: 6 new pytest cases (+ asserts in the read-helper and migration tests); web/src/parent/style.test.tsx (7: data-style at load, soft default, removed on unmount and on sign-out; picker lists four with hints and reflects the key, PATCHes {style} and restyles at once across navigation without refetch, keeps the old style on a failed save). make test green: ruff, pytest 872, tsc, vitest 352.
Screenshots (Chrome via playwright-core from the session scratchpad, make dev on a throwaway SQLite + media folder in the scratchpad, scripts/seed.py with parent@example.test, made-up child Robin 4y3m, fronting goal approved + stopping draft; style set by PATCH, data-style asserted on every page): task35-shots/<screen>-<width>-<style>.png for child-page, goal-review, kid-scoring, plus settings, at 390 and 1280, styles soft, playful, calm, plain (32 files). 44px audit: nothing under 44px except checkboxes and radios inside 44px labels. Nothing looked broken. Observed, not changed: in playful the Approved pill is green text on the violet --accent-soft (plan step 2 mapping; contrast passes). Chrome on macOS has no ui-rounded, so soft/playful/calm render in system-ui there.

Follow-up (coordinator note from the 35.1 round-2 review): SPEC 3.2 kid bullet now states that parent cards inside kid mode (gate, scoring-tips card, parent details) keep the kid font and heading tokens, so a style changes their colors and shapes but not --font-body, --font-heading, --heading-weight; folded into the 1.28 changelog line. Also fixed a race in web/src/parent/style.test.tsx found under make test load: data-style is set in an effect that can run just after the first paint, so the attribute checks after findByRole now waitFor (10/10 isolated runs and make test green: pytest 872, vitest 352).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Added playful, calm and plain styles as token-only :root[data-style] blocks (plain's --accent-soft lightened to pass contrast; new --radius-field keeps inputs from turning into pills in playful), a style display setting (soft default, unknown stored value reads as soft, PATCH 422 on unknown or null), HouseholdProvider setting data-style on <html>, and a Look choice with one-line hints in Settings. Tests: pytest style cases, web/src/parent/style.test.tsx, styles.test.ts by-name check; make test green (pytest 872, vitest 352). 32 per-style screenshots in task35-shots/. SPEC 1.28. TASK-35 verified and closed.
<!-- SECTION:FINAL_SUMMARY:END -->
