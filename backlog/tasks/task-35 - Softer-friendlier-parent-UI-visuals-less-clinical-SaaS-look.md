---
id: TASK-35
title: 'Softer, friendlier parent UI visuals (less clinical SaaS look)'
status: Done
assignee: []
created_date: '2026-11-06 19:52'
updated_date: '2026-11-07 20:30'
labels:
  - frontend
  - design
dependencies: []
priority: low
ordinal: 35000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The parent screens read like a clinical SaaS tool: system-ui font, flat white panels with 1px grey borders, one dark green accent, dense lists and status pills. Parents should feel they are in a warm home app for their kid's speech practice, not a clinician dashboard. Today everything lives in web/src/styles.css (tokens on :root: --bg, --panel, --line, --accent, --radius 12px, buttons at 10px radius). This is a visual pass on parent mode, done mainly through the tokens and shared classes. Kid mode already has its own playful styles and is out of scope unless something clashes. Pairs with TASK-34 (plain-language wording) and TASK-32 (first-run walkthrough): this ticket is look and feel, not wording or flow. Plan first: show a before and after on two or three key screens (child page, goal review, scoring) before applying it everywhere.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A short plan with a before and after of 2 or 3 parent screens is agreed before the full change
- [x] #2 Warmer palette and softer shapes: rounder corners, fewer hard borders (soft shadows or tinted panels instead), friendlier font or font pairing, more breathing room
- [x] #3 Changes are made through the :root tokens and shared classes in web/src/styles.css, not per-component overrides
- [x] #4 Text and controls keep WCAG AA contrast and the 44px touch targets
- [x] #5 Error, warning and info states still read clearly and are distinct from each other
- [x] #6 Checked on a phone-width screen and on desktop
- [x] #7 Several selectable visual styles (for example soft default, playful, calm or plain), each a set of :root token values switched by an attribute on the root element, with no framework or rebuild needed
- [x] #8 The chosen style is picked in parent settings (the same settings place as TASK-31 and TASK-34), applies at once and persists
- [x] #9 Hard-coded colors outside :root in styles.css (about 17 today) move to tokens so every style covers the whole parent UI
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Plan for AC #1 (owner has pre-approved plans as proposed; the before/after screenshots are taken by the 35.1 builder, who then checks AC #1 and sets this ticket In Progress).

Today: web/src/styles.css has one :root token block (--bg #f7f8f4, --panel #fff, --ink, --muted, --line #d9ded4, --accent #2f7d4f, --accent-ink, warn/error/info -bg/-ink, --ok-bg, --radius 12px, --tap 44px), system-ui font, 1px --line borders on every panel, card, fieldset and button, 10px control radius, 12px gaps, no shadows. Kid mode (.kid and below) has its own look, with a per-interest --theme-bg / --theme-accent set inline from web/src/kid/themes.ts.

1. Warm default style ("soft"), all on :root (values are the starting point; the contrast test in step 5 has the final say, and the builder may nudge a value to pass it, noting why).
   - Palette: --bg #faf6ef (warm cream); --panel #fffdf9; --panel-tint #f4eee5 (nested sections, quote, picture well, sticky bar); --ink #2b2622; --muted #6b6158; --line #e8dfd2 (decorative dividers only); --field-line #8f8477 (input and checkbox edges, 3:1 against --field-bg); --field-bg #fffefb; --accent #2f7350 (sprout green, a touch deeper and warmer than today); --accent-ink #ffffff (text on accent); --accent-soft #e3efe5 (current nav item, approved status, hover tint); --focus #4f8f66 (focus ring, 3:1 on --bg and --panel); --on-danger #ffffff.
   - States, each its own hue family plus a stronger edge color: --ok-bg #e3f1e5, --ok-ink #245c3d, --ok-line #5e9c74; --warn-bg #fcefd2, --warn-ink #694800, --warn-line #d1a136; --error-bg #fbe5e1, --error-ink #8d2a1e, --error-line #df9f93; --info-bg #e5eef8, --info-ink #1f4068, --info-line #86a8d0; --neutral-bg #efe9e0 (archived status, ink --muted).
   - Shape: --radius 18px (panels, cards, fieldsets, banners, gate); --radius-control 14px (buttons, inputs, nav links; was a literal 10px); --radius-sm 10px (quote, picture, confirm, play-problem); pills stay 999px.
   - Depth instead of borders: --shadow-sm 0 1px 2px rgb(60 45 30 / 6%), 0 2px 8px rgb(60 45 30 / 6%) on panels, cards, fieldsets and the top bar; --shadow 0 2px 4px rgb(60 45 30 / 5%), 0 8px 24px rgb(60 45 30 / 8%) for the gate and raised cards; --panel-border transparent (panels keep a 1px border in that color, so Windows forced-colors mode still draws edges). Buttons: default buttons get --panel-tint fill and no hard border; secondary keeps a 1.5px --accent border; inputs keep a 1px --field-line border.
   - Font: --font-body and --font-heading = ui-rounded, "SF Pro Rounded", "Nunito", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif. No @font-face and no web font download: iPhone and iPad (the owner's devices) get SF Pro Rounded through ui-rounded, offline and installed-PWA use stays font-request free, other systems fall back to today's stack. Headings 700, body 400, line-height 1.5.
   - Spacing: --gap 16px (.stack, .cards, .grid2; was 12px), --pad 16px 20px (panel, card, banner; was 12px 16px), --page-pad 16px phone / 24px from 700px. --tap stays 44px in every style; no style may lower it.
2. Hard-coded colors outside :root (about 17 rules today; the builder greps for every hex, rgb/rgba and named color below the :root block and maps each):
   - Parent UI: button.danger #fff -> --on-danger; focus outline #7cb38f -> --focus; input background #fff -> --field-bg (border -> --field-line); .danger-zone border #e7b9b9 -> --error-line; .badge.unreviewed border #e8c766 -> --warn-line; .status.archived #eee -> --neutral-bg; .flag border #b5c9e0 -> --info-line; .flag.beyond_typical #e8a63c -> --warn-line; .status.approved -> --accent-soft with --ok-ink.
   - Parent-facing parts of kid mode (styles cover these, since the parent reads them): .score-correct #e5f5ea/#2f7d4f -> --ok-bg/--ok-line; .score-close #fff4d6/#c99a1a -> --warn-bg/--warn-line; .score-not_yet #e8f1fb/#3f74b0 -> --info-bg/--info-line; .parent-zone rgba(255,255,255,.92), .parent-details and .scoring-tips rgba(255,255,255,.8/.85) -> --glass (soft: rgb(255 253 249 / 90%)); .gate-backdrop rgba(0,0,0,.45) -> --scrim (rgb(43 38 34 / 45%)); .hold-fill rgba(47,125,79,.25) -> color-mix(in srgb, var(--accent) 25%, transparent).
   - Child-facing kid mode stays out of scope: its literals (.pic-xl, .progress, .hold.corner, .sound-bubble, .pair-card.intended, .play-button, .feedback, .big-start text and shadows, .reward) move to named custom properties declared once on .kid next to --theme-bg/--theme-accent (--kid-card #fff, --kid-glass, --kid-shadow, --kid-on-accent), values unchanged, so no color literal is left outside a token block and the styles never restyle the child's screens.
3. Switching: an attribute on the root element, data-style on <html>. :root holds the soft default; each other style is a :root[data-style="<id>"] { ... } block of token overrides only (no component rules, no framework, no rebuild). A missing or unknown attribute means soft. The login screen (no household yet) shows soft.
4. Styles (35.2), each changing tokens only, states keep their hue families:
   - soft (default): as in step 1.
   - playful: sunnier --bg #fff7ec and --panel-tint #fdecd9, violet accent #6447b8 with --accent-soft #ece6fa (violet, not orange, so the accent never reads as error or warning), --radius 24px, --radius-control 999px (pill buttons), slightly larger shadows, headings 800.
   - calm: cool, quiet: --bg #f2f5f4, --panel #fbfcfc, teal-grey accent #2d6a6e, --accent-soft #e1eeee, lower-saturation state tints (same hues), --radius 16px, faint shadows.
   - plain: close to today's look for parents who prefer it: --font system-ui stack, --panel #ffffff, --panel-border = --line (borders back, no shadows), --radius 12px, --radius-control 10px, --gap 12px, --pad 12px 16px, accent #2f7d4f.
5. Checks (AC #4, #5): a vitest suite web/src/styles.test.ts reads styles.css with fs, parses :root and every :root[data-style] block, resolves var() and computes WCAG 2.x contrast for a table of pairs in every style: text 4.5:1 for --ink and --muted on --bg, --panel and --panel-tint; --accent on --panel and --bg (links); --accent-ink on --accent; --on-danger on --error-ink; --accent on --accent-soft (current nav); each state ink on its own bg; --ok-ink on --accent-soft. Non-text 3:1 for --field-line on --field-bg, --focus on --bg and --panel, --accent on --panel (secondary button edge), each --*-line on --panel. It also asserts: --tap is 44px and never overridden; error, warn and info backgrounds differ in hue by at least 40 degrees from each other and the accent by at least 30 from error and warn, in every style; no color literal (hex, rgb/rgba/hsl, named color) appears outside :root, :root[data-style] and the .kid token block. 44px at runtime: the screenshot script (step 7) also lists any visible button, link, input or select under 44px tall on each captured screen; the builder fixes or explains each. Error, warning and info also differ by shape, not only tint: .banner gets a 4px left edge in its --*-line color, and the badge and status pills keep their text labels.
6. Persistence (35.2): new display-settings key style: Literal["soft", "playful", "calm", "plain"], default "soft", in app/display_settings.py (DisplaySettings field, optional on DisplaySettingsPatch, 422 on an unknown value via extra=forbid and the Literal, a stored unknown value read as "soft" like a retired key), make types, DEFAULT_DISPLAY in web/src/session.tsx and web/src/test/render.tsx. HouseholdProvider sets document.documentElement.dataset.style from display.settings.style in an effect, at load and on every change (the PATCH result updates display, so the effect re-runs), and removes the attribute when it unmounts (sign-out returns to soft). Settings, Display section: a "Look" fieldset of four radios (like the terms control), each label with a one-line hint, keys parent.settings.style* in common.ts.
7. Before/after screenshots: web/package.json has no headless browser and none should be added to the repo. The machine has Google Chrome and cached Playwright browsers, so the builder installs playwright-core in a scratch folder outside the repo (npm install --before=<two weeks back>) and drives Chrome (channel "chrome") against make dev, run with DATABASE_URL and MEDIA_DIR pointing at a throwaway SQLite file and media folder outside the repo, seeded with scripts/seed.py (made-up email, household and password) and a made-up child ("Robin", age 4) and goal from Pick from lists (no LLM calls). Screens, each at 390x844 and 1280x800: the child page, a goal review, and kid mode scoring (score bar, and the What did you hear panel if reachable). Before = main before any CSS change; after = the finished 35.1; 35.2 adds one after per style. Files go to /Users/arthurcarroll/Library/Application Support/Claude/side-session-notes/local_ed681412-ff9a-4e53-8091-2b4b394ead36/task35-shots/ named <screen>-<width>-<before|after|style>.png, listed in the child ticket notes. Never use the repo's sound-sprouts.db (it may hold the family's data). If the browser can't be driven, the builder describes each screen instead and says so.
8. SPEC: 35.1 adds a 3.2 Look and styles subsection (tokens on :root, the token groups, the no-literals rule and its test, data-style switching, the soft default, kid mode keeping its own look) with a changelog line; 35.2 adds the style key to section 6, the four styles to 3.2 and a changelog line.

Split:
- 35.1 Warm default style through tokens: steps 1, 2, 3 (data-style attribute support in CSS only; the soft block is :root), 5 and 7 (before and after), SPEC 3.2. Parent AC #1 (screenshots and checking it), #2, #3, #4, #5, #6, #9.
- 35.2 Selectable styles and the Settings picker: step 4, 6, 7 (one after per style), SPEC 6 and 3.2. Parent AC #7, #8; its builder verifies every parent AC and closes TASK-35. Depends on 35.1.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
AC #1: before/after screenshots of the child page, goal review and kid-mode scoring at 390x844 and 1280x800 are in the coordinator notes folder task35-shots/ (listed in TASK-35.1 notes); the plan was pre-approved by the owner.

Closing check (TASK-35.2 builder) on main at 0028c4f, make test green (ruff, pytest 872, tsc, vitest 352):
- AC #2 warmer palette and softer shapes: soft default on :root in web/src/styles.css (35.1, 7f2a7b0): cream --bg, off-white --panel, --radius 18px / --radius-control 14px, --shadow-sm instead of grey borders (transparent --panel-border), rounded system font stack, --gap 16px and --pad 16px 20px. Visible in task35-shots/*-after.png and *-soft.png.
- AC #3 tokens and shared classes: every value is a token; styles.test.ts checks no color literal outside token blocks, every var() declared, :root[data-style] blocks token-only. Components gained no inline style or per-component color (35.1 review).
- AC #4 AA contrast and 44px: styles.test.ts checks the text (4.5:1) and non-text (3:1) pair table and --tap 44px (set only on :root) in all four styles; screenshot 44px audit in each style found nothing under 44px except checkboxes/radios inside 44px labels.
- AC #5 error, warning, info distinct: hue gaps of 40 degrees (accent 30 from error and warn) tested per style; banners have a 4px left edge in their state line color (tested); badges and pills keep text labels.
- AC #6 phone and desktop: screenshots at 390x844 and 1280x800 for every style (35.1 before/after, 35.2 per style) in task35-shots/.
- AC #7 selectable styles: :root[data-style=playful|calm|plain] token blocks (35.2, 0028c4f) switched by data-style on <html>; soft is :root; styles.test.ts checks the blocks by name against STYLE_IDS.
- AC #8 picked in settings, applies at once, persists: display setting style (app/display_settings.py, GET/PATCH display-settings, per household), Settings > Display > Look radios, HouseholdProvider sets data-style on load and change; tests/api/test_display_settings.py and web/src/parent/style.test.tsx.
- AC #9 hard-coded colors moved to tokens: 35.1 mapped every literal (plan step 2); the no-literals test passes.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Parent mode now looks like a warm home app instead of a clinical dashboard, and each household can choose how it looks. 35.1 moved every color, radius, shadow, font and spacing value in web/src/styles.css to tokens on :root, shipped the warm soft default, isolated kid mode's child-facing look on .kid, and added web/src/styles.test.ts (AA contrast pairs, 44px --tap, state hue gaps, no literals, a kid-mode cascade check). 35.2 added playful, calm and plain as :root[data-style] token blocks, a per-household style display setting (default soft) picked from a Look choice in Settings, and HouseholdProvider setting data-style on <html>. SPEC 3.2 and 6, version 1.28. Verified with make test (pytest 872, vitest 352) and before/after and per-style screenshots at 390 and 1280 in the coordinator notes folder task35-shots/.
<!-- SECTION:FINAL_SUMMARY:END -->
