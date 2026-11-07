---
id: TASK-35.1
title: Warm default style through tokens (TASK-35a)
status: To Do
assignee: []
created_date: '2026-11-07 19:33'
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
- [ ] #1 Before any CSS change, before screenshots of the child page, a goal review and kid-mode scoring are taken at 390x844 and 1280x800 (method in TASK-35 plan step 7, throwaway database, made-up data) and saved under the coordinator notes folder task35-shots/; after screenshots of the same screens follow the change; the files are listed in this ticket's notes; then TASK-35 AC #1 is checked and TASK-35 is set In Progress
- [ ] #2 The soft default from the plan is on :root: warm palette (bg, panel, panel tint, ink, muted, line, field line and bg, accent, accent ink, accent soft, focus, on-danger), state tokens ok/warn/error/info each with bg, ink and line, neutral bg, radius 18px with control and small radii, shadow tokens, a rounded system font stack with no web font download, and the gap and padding tokens; values may differ from the plan only where the contrast test needs it, noted in the ticket
- [ ] #3 Panels, cards, fieldsets and the top bar use soft shadows or tinted fills instead of hard 1px grey borders (keeping a transparent border for forced-colors mode); buttons and inputs use the control radius; spacing uses the gap and padding tokens
- [ ] #4 Every change is made through tokens and the shared classes in web/src/styles.css; no component file gains inline styles or per-component color overrides
- [ ] #5 No color literal (hex, rgb/rgba/hsl or named color) remains outside :root, :root[data-style] blocks and the .kid token block; each former literal maps to a token as in plan step 2 (score buttons to ok/warn/info, parent zone and parent cards to --glass, gate backdrop to --scrim, hold fill via color-mix on --accent); child-facing kid-mode literals move to custom properties on .kid with unchanged values
- [ ] #6 The CSS already honours a data-style attribute on the root element: a :root[data-style] block of token overrides would restyle the whole parent UI (proved in the test by parsing, not by shipping a second style)
- [ ] #7 Error, warning and info banners are distinct by hue and by shape: .banner has a 4px left edge in its state line color; badges and status pills keep their text
- [ ] #8 WCAG AA holds: text pairs at 4.5:1 and non-text pairs (field edges, focus ring, secondary button edge, state lines) at 3:1, per the pair table in plan step 5; --tap stays 44px; the screenshot script's 44px audit finds no visible control under 44px on the captured screens, or each exception is fixed or explained in the notes
- [ ] #9 Checked at phone width (390px) and desktop (1280px) on the captured screens, with anything that looked wrong fixed or recorded in the notes
- [ ] #10 Tests: a new vitest suite web/src/styles.test.ts parses styles.css and checks the contrast pair table, the 44px --tap, distinct state hues and the no-literals rule for every style block present; existing vitest suites and text.test.tsx still pass; make test passes (ruff, pytest, tsc, vitest)
- [ ] #11 SPEC gains section 3.2 Look and styles (tokens on :root and their groups, no color literals outside token blocks and the test that enforces it, data-style switching, the soft default, kid mode keeping its own look), version bumped, with a changelog entry
<!-- AC:END -->
