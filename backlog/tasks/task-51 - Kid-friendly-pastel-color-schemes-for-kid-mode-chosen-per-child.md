---
id: TASK-51
title: 'Kid-friendly pastel color schemes for kid mode, chosen per child'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:25'
updated_date: '2026-11-11 19:41'
labels:
  - frontend
  - kid-mode
  - ux
dependencies: []
references:
  - TASK-35.2
priority: medium
ordinal: 59000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The owner wants kid mode to look more like it was made for a young child: soft pastel colors such as baby blue or pink, picked to suit the child. Today kid mode takes its colors from the interest theme (web/src/kid/themes.ts, e.g. dinosaurs green, vehicles orange) or the stars fallback, and the parent-side styles from TASK-35.2 (soft, playful, calm, plain) deliberately leave kid mode alone. This ticket adds a per-child kid-mode color scheme. The parent picks it; the app never infers it from anything about the child.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Kid mode offers at least five pastel schemes, including pastel blue and pastel pink plus gender-neutral ones (for example mint, lavender, sunny yellow), applied through color tokens to kid-mode backgrounds, buttons, the progress bar and the done screen
- [x] #2 The scheme is chosen per child in the child form (Practice settings) with a visible swatch for each; the default is a neutral scheme or the current theme colors, never derived from the child's name or anything else
- [x] #3 Theme stickers and words still follow the child's interests; only the colors change
- [x] #4 Every scheme passes AA contrast for text and the scoring buttons, and keeps right, close and not-yet clearly distinct (extend web/src/styles.test.ts or a kid-mode equivalent)
- [x] #5 The choice is stored on the server per child, survives reloads and devices, and is included in the child data export; scheme names and hints come from the text dictionary in both term sets
- [x] #6 Tests cover the default, saving a scheme, kid mode applying it, and an unknown stored value falling back to the default; SPEC updated
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Server: Child.kid_colors column (string, default theme), KidColors Literal (theme, blue, pink, mint, lavender, sunny, peach) in app/api/children.py; ChildOut.kid_colors reads an unknown stored value as theme; ChildPatch.kid_colors optional (unknown value 422), not a practice setting so it never makes settings custom and a band move never resets it. Alembic migration adding the column with server_default theme. Child export already dumps whole child rows; add a test that it carries kid_colors. make types.
2. CSS: one token block per pastel scheme, [data-kid-colors="<id>"] { --theme-bg; --theme-accent } placed after .kid, so it works on kid mode's <main> and on a swatch in the child form. Theme (default) keeps the interest theme colors set inline from kid/themes.ts.
3. Contrast: every scheme passes kid-ink and kid-muted on --theme-bg (4.5), kid-on-accent (white) on --theme-accent (4.5, Start button), --theme-accent on --theme-bg and on --kid-card (3, progress bar and borders). The interest theme accents in kid/themes.ts fail today (stars white-on-gold 1.87:1), so darken those accents in place (same hue) to pass too; the default stays the child's interest colors.
4. styles.test.ts: scheme blocks recognised as kid token blocks, exactly KID_COLOR_IDS minus theme, token overrides of --theme-bg/--theme-accent only (so scoring buttons, which use the household style tokens, are untouched and stay distinct), contrast pairs per scheme; a themes.ts contrast test for every interest theme and stars.
5. KidMode.tsx (small edit, away from the sticker logic): data-kid-colors on <main> when a known non-theme scheme is set, and no inline theme colors then; unknown or missing value falls back to theme.
6. ChildForm: Colors in kid mode fieldset, radios with a swatch each (theme swatch shows this child's interest colors), PATCHes kid_colors only when changed. Copy in web/src/text/common.ts (shared by both term sets) as parent.childForm.kidColors* families registered in text.test.tsx.
7. Tests: pytest default, patch, 422 unknown, stored unknown reads theme, survives band move/settings edit, export, migration up/down; vitest form default + saving, kid mode applying a scheme, unknown value fallback. fixtures default.
8. SPEC: section 6 (Child.kid_colors), kid-mode section, changelog + version bump. make test.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented per the plan. Server: Child.kid_colors (String(20), default theme), migration b4d9e2a7c6f1 (down a8c2e4f6b1d3); KidColors Literal theme|blue|pink|mint|lavender|sunny|peach in app/api/children.py, kid_colors_of reads an unknown stored value as theme, PATCH unknown is 422, null/missing keeps it; not a practice setting. Export carries it with the child row (no data_rights change needed). make types run.
Frontend: web/src/kid/colors.ts (KID_COLOR_IDS tied to the API type, kidColorsOf fallback, kidColorProps). styles.css [data-kid-colors=<id>] blocks after .kid override only --theme-bg/--theme-accent, plus .kid-swatch. KidMode.tsx: 3-line change at the <main> (data attribute for a scheme, inline interest colors for theme), nothing near the sticker logic. ChildForm: Colors in kid mode fieldset (edit form only, like Record tries; a new child starts on theme), radios with swatch and hint; the theme swatch follows the typed interests. Copy in web/src/text/parent/childForm.ts (shared by both term sets), families registered in text.test.tsx.
Contrast decision: the interest theme accents failed AA badly (stars white-on-gold 1.87:1, vehicles 2.14:1), so they were darkened in kid/themes.ts with the same hue until white text on the accent is 4.5:1 and the accent is 3:1 on its background; .kid's stars default follows. Visible change for every child on the default. Pastel scheme accents chosen to the same rule (4.9 to 5.7:1).
Scoring buttons are parent-facing (household style tokens); the suite checks they read no scheme token and that ok/warn/info backgrounds are 40+ degrees apart in hue in every style.
Tests: tests/api/test_kid_colors.py (8), migration up/down test, styles.test.ts kid scheme suite, web/src/kid/colors.test.tsx (10). make test: ruff and ruff format clean, pytest 1469 passed, tsc clean; vitest had to be rerun with fewer workers because the machine was overloaded (workers failed to start), all 40 files / 728 tests pass across the runs. SPEC 1.62 (6, 7, 3.2, 10 Colors, 20, changelog). No screenshots taken.

Review round 1: merged main; migration b4d9e2a7c6f1 now revises TASK-50's b9d4e6a2c8f1 (alembic heads: one); migration test bases on b9d4e6a2c8f1. Conflicts: KidMode.tsx imports (kept both), SPEC version/changelog (main's 1.62 to 1.66 kept, TASK-51 entry renumbered 1.67). Reran ruff + format, tsc, pytest test_migrations/test_kid_colors/test_data_rights/test_audit_and_recording_switch (51 passed), vitest colors/kidmode/styles/text/data-rights/children with --maxWorkers=1 --testTimeout=60000 (427/428, the one failure the known flaky children.test.tsx number-field test, which passed 2/2 alone; no Errors line).

Finalize: merged main again (SPEC TASK-51 entry now 1.72, Version 1.72; main's 1.67 to 1.71 kept); alembic heads: b4d9e2a7c6f1 only. ruff + format clean, make types no diff, tsc clean, full pytest 1482 passed, vitest colors/kidmode/styles/text/data-rights/children --maxWorkers=1 --testTimeout=60000: 427/427, no Errors line. AC evidence: #1 styles.test.ts kid scheme block suite + colors.test.tsx (six pastel schemes as tokens on kid mode's main); #2 colors.test.tsx form tests (swatches, theme default, never inferred) + test_kid_colors default test; #3 colors.test.tsx keeps interest stickers under a scheme; #4 styles.test.ts contrast per scheme/theme and score-button isolation and hue gaps; #5 test_kid_colors save/reload/export + text.test.tsx families; #6 tests listed plus SPEC 6, 7, 3.2, 10 Colors, 20, 1.72.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Kid mode colors are now picked per child by the parent: Child.kid_colors (theme, the default interest-theme colors, or pastel blue, pink, mint, lavender, sunny, peach), migration b4d9e2a7c6f1, unknown stored value reads as theme, unknown PATCH is 422, in the child export. Child form has a Colors in kid mode picker with swatches and hints (dictionary keys shared by both term sets). Pastel schemes are [data-kid-colors] token blocks over --theme-bg and --theme-accent; stickers and words still follow interests. Interest-theme accents were darkened (same hues) so every scheme and theme passes AA for the Start button and 3:1 for accent marks; score buttons read no scheme token. Verified with tests/api/test_kid_colors.py, a migration up/down test, styles.test.ts scheme suite and web/src/kid/colors.test.tsx; full pytest 1482 passed, tsc and ruff clean, touched vitest files 427/427. SPEC 1.72.
<!-- SECTION:FINAL_SUMMARY:END -->
