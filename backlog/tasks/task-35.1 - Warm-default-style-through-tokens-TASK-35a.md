---
id: TASK-35.1
title: Warm default style through tokens (TASK-35a)
status: Done
assignee:
  - '@claude'
created_date: '2026-11-07 19:33'
updated_date: '2026-11-07 20:03'
labels:
  - frontend
  - design
dependencies: []
parent_task_id: TASK-35
type: feature
ordinal: 42000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
First step of TASK-35 (read its implementation plan first; the owner has approved it as proposed). The parent screens look like a clinical SaaS tool: system-ui font, flat white panels with 1px grey borders, a single dark green accent, tight 12px spacing. Parents should feel they are in a warm home app for their child's speech practice. All styling lives in web/src/styles.css; its :root tokens drive most of it, but about 17 rules below :root still hard-code colors, so any new palette would leave gaps. This ticket moves every color to tokens, ships the warm 'soft' default from the plan, and adds the contrast and no-literals test that TASK-35.2's selectable styles will rely on. Kid mode keeps its own child-facing look; only its parent-facing parts (score bar, parent zone, parent card, gate) follow the tokens. Before and after screenshots are part of the work: the repo has no headless browser and none goes into it; the plan (step 7) says how to drive the installed Chrome from a scratch folder against a throwaway database with made-up data. Never use the repo's sound-sprouts.db and never put a real child's name or data in screenshots, tickets or code.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Before any CSS change, before screenshots of the child page, a goal review and kid-mode scoring are taken at 390x844 and 1280x800 (method in TASK-35 plan step 7, throwaway database, made-up data) and saved under the coordinator notes folder task35-shots/; after screenshots of the same screens follow the change; the files are listed in this ticket's notes; then TASK-35 AC #1 is checked and TASK-35 is set In Progress
- [x] #2 The soft default from the plan is on :root: warm palette (bg, panel, panel tint, ink, muted, line, field line and bg, accent, accent ink, accent soft, focus, on-danger), state tokens ok/warn/error/info each with bg, ink and line, neutral bg, radius 18px with control and small radii, shadow tokens, a rounded system font stack with no web font download, and the gap and padding tokens; values may differ from the plan only where the contrast test needs it, noted in the ticket
- [x] #3 Panels, cards, fieldsets and the top bar use soft shadows or tinted fills instead of hard 1px grey borders (keeping a transparent border for forced-colors mode); buttons and inputs use the control radius; spacing uses the gap and padding tokens
- [x] #4 Every change is made through tokens and the shared classes in web/src/styles.css; no component file gains inline styles or per-component color overrides
- [x] #5 No color literal (hex, rgb/rgba/hsl or named color) remains outside :root, :root[data-style] blocks and the .kid token block; each former literal maps to a token as in plan step 2 (score buttons to ok/warn/info, parent zone and parent cards to --glass, gate backdrop to --scrim, hold fill via color-mix on --accent); child-facing kid-mode literals move to custom properties on .kid with unchanged values
- [x] #6 The CSS already honours a data-style attribute on the root element: a :root[data-style] block of token overrides would restyle the whole parent UI (proved in the test by parsing, not by shipping a second style)
- [x] #7 Error, warning and info banners are distinct by hue and by shape: .banner has a 4px left edge in its state line color; badges and status pills keep their text
- [x] #8 WCAG AA holds: text pairs at 4.5:1 and non-text pairs (field edges, focus ring, secondary button edge, state lines) at 3:1, per the pair table in plan step 5; --tap stays 44px; the screenshot script's 44px audit finds no visible control under 44px on the captured screens, or each exception is fixed or explained in the notes
- [x] #9 Checked at phone width (390px) and desktop (1280px) on the captured screens, with anything that looked wrong fixed or recorded in the notes
- [x] #10 Tests: a new vitest suite web/src/styles.test.ts parses styles.css and checks the contrast pair table, the 44px --tap, distinct state hues and the no-literals rule for every style block present; existing vitest suites and text.test.tsx still pass; make test passes (ruff, pytest, tsc, vitest)
- [x] #11 SPEC gains section 3.2 Look and styles (tokens on :root and their groups, no color literals outside token blocks and the test that enforces it, data-style switching, the soft default, kid mode keeping its own look), version bumped, with a changelog entry
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Before screenshots (TASK-35 plan step 7): playwright-core in a scratch folder outside the repo, Chrome channel, make dev against a throwaway SQLite DB and media folder outside the repo, seeded household and made-up child Robin (4) with a Pick from lists goal; child page, goal review, kid-mode scoring at 390x844 and 1280x800; 44px audit.
2. web/src/styles.test.ts first: parse :root, :root[data-style] and .kid token blocks, resolve var(), WCAG pair table (plan step 5), --tap 44px never overridden, state hue distance, no color literal outside token blocks, data-style override proof by parsing.
3. Token work in web/src/styles.css: soft palette, state tokens, radii, shadows, rounded system font stack, gap/pad tokens; literal-to-token map per plan step 2; kid child-facing literals to custom properties on .kid; .banner 4px left edge in state line color.
4. After screenshots and 44px audit; phone and desktop check.
5. SPEC 3.2 Look and styles, version 1.26, changelog.
6. make test green, commit with backlog files; check TASK-35 AC #1, set TASK-35 In Progress.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Screenshots (made-up household and child Robin, 4y3m, minimal_pairs, fronting goal approved, stopping goal left as a draft; throwaway SQLite DB and media folder in a scratch folder outside the repo; playwright-core 1.64.1 driving Chrome headless). Notes folder: /Users/arthurcarroll/Library/Application Support/Claude/side-session-notes/local_ed681412-ff9a-4e53-8091-2b4b394ead36/task35-shots/
- Before (taken before any CSS change): child-page-390-before.png, child-page-1280-before.png, goal-review-390-before.png, goal-review-1280-before.png, kid-start-390-before.png, kid-start-1280-before.png, kid-scoring-390-before.png, kid-scoring-1280-before.png, kid-heard-390-before.png, kid-heard-1280-before.png
- After: the same ten names with -after.
- kid-heard is the What did you hear panel after Not yet. In the after set its one-time tip line is gone and the timer bar shows, because the tip was marked seen during the before run (state, not CSS).

Token values changed from the plan, each to pass styles.test.ts:
- --warn-line #d1a136 -> #b08526, --error-line #df9f93 -> #c87064, --info-line #86a8d0 -> #6a8fbd: plan values were 2.2 to 2.4:1 on --panel, under the 3:1 non-text rule (now 3.32, 3.47, 3.29).
- --error-bg #fbe5e1 -> #fbe4e4 and --warn-bg #fcefd2 -> #fcf0cc: plan hues were 9 and 41 degrees (32 apart, under 40); now 0 and 45. Inks still pass (6.98 and 7.31).
Decisions:
- Literal rule: a color literal is allowed only in a custom property declared in :root, a :root[data-style] block, or .kid. transparent and currentColor are allowed anywhere (no palette). Kid glass tints are color-mix(in srgb, var(--kid-card) N%, transparent), equal to the old rgba(255,255,255,.N) values, so kid mode needs only --kid-card, --kid-on-accent, --kid-shadow, --kid-shadow-soft.
- Banner edge: .banner has border-left 4px solid var(--banner-line, transparent); each state sets --banner-line to its --*-line token (ok included).
- Added --heading-weight (700) so 35.2 playful can set 800 through a token.
- --page-pad 16px, overridden to 24px by :root inside the 700px media query.
- Kid mode font: .kid sets font-family var(--kid-font), the rounded stack, fixed so no parent style changes the child's screens. This is a small change to kid mode (was system-ui); in Chrome on macOS it renders as system-ui anyway, on iPhone/iPad as SF Pro Rounded.
- Default buttons: --panel-tint fill with a 1px transparent border (forced colors); secondary 1.5px --accent border; inputs 1px --field-line on --field-bg.
- .status.approved now --accent-soft with --ok-ink; nav current item --accent-soft.
- data-style proof: the test appends a :root[data-style=probe] block to the parsed CSS and shows it becomes a style whose tokens override :root and resolve through var() chains; another test asserts every var() a rule reads is a declared token, so token overrides reach every rule.

44px audit (script lists visible button, a, input, select, textarea, summary under 44px tall): none on child page, kid start, kid scoring or What did you hear at 390 and 1280. Goal review: the 24px word checkboxes, each inside a label.check that is 44px tall (the label is the tap target), so no exception. Fixed: at 390px some of those checkboxes were squeezed to 13 to 21px wide by flex shrink (seen in the before audit); label.check input now has flex: none (all 24x24 after).
Phone/desktop check: compared before/after at 390 and 1280; nothing looked wrong. Note: Chrome on macOS does not support ui-rounded, so the screenshots show system-ui; Safari on iPhone/iPad picks SF Pro Rounded.
Validation: make test green (ruff, pytest 867, tsc, vitest 205 incl. 38 in styles.test.ts).

Fix round 1 (reviewer findings):
- Finding 1 (h1 rule reached the child's greeting): .kid now re-declares --font-heading: var(--kid-font) and --heading-weight: 700, and sets color: var(--kid-ink) itself, so neither the shared h1/button rules nor inheritance from :root carry a style into the child's screens. The new test also found three more leaks of the same kind, fixed the same way: .reward and .play-button took color --ink from the shared button rule (now --kid-ink), and the missing-picture placeholder at xl size took --muted and --line from .pic-missing (new .pic-xl.pic-missing rule on --kid-muted and --kid-line). New .kid tokens --kid-ink #2b2622, --kid-muted #6b6158, --kid-line #e8dfd2 equal today's soft values, so nothing looks different. Parent-facing kid parts (.parent-zone, .parent-details, .scoring-tips, .gate) set color: var(--ink) again so they still follow the styles. Headings inside parent-facing kid parts (scoring tips, gate) now use the kid font and weight; kid mode uses the rounded font on its own (SPEC 3.2), so this is intended.
- Finding 2: .play-problem border-radius is a literal 10px (kid mode's shape). Decision: it keeps --warn-bg/--warn-ink, since it is a status line the grown-up reads and should read as a warning in every style; the test allows exactly those two tokens for it.
- Test: styles.test.ts gains a kid mode suite. CHILD_FACING lists every child-facing element (tag and classes); for each, the test matches every rule (shared element rules included, ancestors ignored so it over-matches), computes the cascade winners (specificity, source order, shorthands covering longhands) and fails on any var() that is not declared on .kid, a per-rule knob no token block declares, or --tap. .kid must set color and font-family itself. State rules (:focus-visible, :disabled, [aria-disabled]) are out of scope (keyboard focus ring; child controls never disabled). It also fails if KidMode.tsx or the activities render a class not classified as child- or parent-facing, checks each listed element exists in the source, and proves itself non-vacuous (injected leak, .kid without the heading tokens, a style overriding a knob).
- Finding 3: contrast pairs added: --ink and --muted on each of --ok-bg, --warn-bg, --error-bg, --info-bg (text); --field-line on --panel and --panel-tint, --accent and --focus on --panel-tint (non-text). All pass for soft.
- SPEC 1.27: 3.2 kid mode bullet says how isolation is guaranteed (and the play-problem exception), checks bullet describes the kid suite; changelog line.
- Validation: make test green (ruff, pytest, tsc, vitest 221 incl. 54 in styles.test.ts).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Moved every color in web/src/styles.css to tokens and shipped the warm soft default on :root (palette, ok/warn/error/info bg/ink/line, radii, shadows, rounded system font stack, gap/pad tokens). Panels, cards, fieldsets and the top bar use soft shadows over a transparent border; banners get a 4px state-colored left edge; kid mode's child-facing colors are tokens on .kid. New web/src/styles.test.ts checks AA contrast pairs, 44px --tap, state hues, no literals and data-style switching. SPEC 3.2 added (v1.26). Verified with before/after screenshots at 390 and 1280, the 44px audit and make test.
<!-- SECTION:FINAL_SUMMARY:END -->
