---
id: TASK-35
title: 'Softer, friendlier parent UI visuals (less clinical SaaS look)'
status: To Do
assignee: []
created_date: '2026-11-06 19:52'
updated_date: '2026-11-06 19:54'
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
- [ ] #1 A short plan with a before and after of 2 or 3 parent screens is agreed before the full change
- [ ] #2 Warmer palette and softer shapes: rounder corners, fewer hard borders (soft shadows or tinted panels instead), friendlier font or font pairing, more breathing room
- [ ] #3 Changes are made through the :root tokens and shared classes in web/src/styles.css, not per-component overrides
- [ ] #4 Text and controls keep WCAG AA contrast and the 44px touch targets
- [ ] #5 Error, warning and info states still read clearly and are distinct from each other
- [ ] #6 Checked on a phone-width screen and on desktop
- [ ] #7 Several selectable visual styles (for example soft default, playful, calm or plain), each a set of :root token values switched by an attribute on the root element, with no framework or rebuild needed
- [ ] #8 The chosen style is picked in parent settings (the same settings place as TASK-31 and TASK-34), applies at once and persists
- [ ] #9 Hard-coded colors outside :root in styles.css (about 17 today) move to tokens so every style covers the whole parent UI
<!-- AC:END -->
