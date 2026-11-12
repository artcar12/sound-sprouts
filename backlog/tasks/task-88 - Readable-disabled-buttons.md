---
id: TASK-88
title: Readable disabled buttons
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-11 19:05'
updated_date: '2026-11-12 01:21'
labels:
  - frontend
  - ux
dependencies: []
references:
  - .agent-runs/REVIEW-ux2-synthesis.md
priority: high
ordinal: 96000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review round 2 synthesis 2026-11-11 (.agent-runs/REVIEW-ux2-synthesis.md, item 6), from screenshots 13, 15, 05. 50% opacity turns white-on-green into pale unreadable text. File: styles.css around line 277.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Disabled buttons use a neutral fill and a darker grey label that still reads as unavailable
- [ ] #2 Label contrast is at least 4.5:1
- [ ] #3 Tests cover the change; make test passes
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Add :root tokens --disabled-bg (var(--neutral-bg)), --disabled-ink (var(--muted)), --disabled-line (var(--field-line)) so every style gets its own greys.
2. Replace opacity: 0.5 on button:disabled / [aria-disabled] with the neutral fill, grey label and a dashed edge in --disabled-line (a non-color cue that it is unavailable); button.link keeps no fill and no edge when disabled.
3. styles.test.ts: contrast pairs for --disabled-ink on --disabled-bg, --panel, --panel-tint, --bg in every style; the disabled rule beats primary, secondary, danger and score buttons in the cascade and uses no opacity; disabled ink differs from --ink and the fill from --accent; child-facing kid buttons are never rendered disabled (kid themes never reach a disabled button; parent-facing ones in kid mode use :root tokens).
4. SPEC 3.2 bullet + changelog entry.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Replaced opacity: 0.5 with three :root tokens: --disabled-bg (var(--neutral-bg)), --disabled-ink (var(--muted)), --disabled-line (var(--field-line)), so each style gets its own greys with no per-style override needed. The disabled rule sets the fill, label, a dashed edge (non-color cue it is unavailable) and keeps cursor: not-allowed; button.link keeps no fill or edge when disabled.
Label contrast on its fill: soft/playful 5.01, calm 5.12, plain 5.19 (old: white on 50% green about 2.1). Also checked on --bg, --panel, --panel-tint.
No dark mode exists. Kid themes: no child-facing kid button is ever disabled (new source test); parent-facing buttons in kid mode (score buttons, menu, scoring tips) use :root tokens, so they are covered by the style checks. Score buttons now go grey when disabled during feedback instead of a faded tint.
Tests: styles.test.ts gains 4 contrast pairs per style, a cascade check that the disabled rule wins fill/label/edge over plain, primary, secondary, danger, small, score and a.button variants for :disabled and aria-disabled, link stays bare, disabled ink lighter than --ink, and the kid source check. Against the old CSS 34 tests fail. SPEC 3.2 bullet and changelog 1.83.
<!-- SECTION:NOTES:END -->
