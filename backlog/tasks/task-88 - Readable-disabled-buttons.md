---
id: TASK-88
title: Readable disabled buttons
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 19:05'
updated_date: '2026-11-12 02:08'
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
- [x] #1 Disabled buttons use a neutral fill and a darker grey label that still reads as unavailable
- [x] #2 Label contrast is at least 4.5:1
- [x] #3 Tests cover the change; make test passes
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

Review round 1 (PASS with fixes): the dashed edge is now a NON_TEXT_PAIRS entry (--disabled-line on --disabled-bg, 3:1). Plain's --field-line goes from #858e82 to #808a7d (2.92 to 3.09); soft 3.03, calm 3.11. The kid-source check now walks each JSX opening tag to its real end (a > inside {...} or a string does not end it) and reads only top-level attributes. A self-test covers an arrow function with > and a disabled-like value, and a mutation (disabled={busy > 0} on big-start after an arrow onClick) fails it. Merged main (TASK-83, 86, 89, 90). The SPEC changelog keeps every entry; this one is now 1.87. TASK-84's button.danger-quiet was not on main at merge time, so it is not in the cascade test yet.
Validation: make test passed in full at 538a2f3 (ruff, 1482 pytest, 902 vitest). After the review fixes and the merge: tsc clean, and styles.test.ts, text/text.test.tsx and check-rows.test.ts pass (387 tests, no Errors line).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Disabled buttons no longer fade to 50% opacity, which left white-on-green near 2:1. One state rule now draws every disabled variant (plain, primary, secondary, danger, small, score buttons and .button links, for disabled and aria-disabled). It uses new :root tokens: --disabled-bg (neutral fill), --disabled-ink (grey label) and --disabled-line (dashed edge), built from each style's own greys. Link buttons stay bare. The label is at least 4.5:1 on its fill, --bg, --panel and --panel-tint in every style (5.0 to 5.2 on the fill), and the edge is at least 3:1 (plain's --field-line is darkened to #808a7d). styles.test.ts checks the contrast pairs, that the state rule wins the cascade over every variant, that no opacity is used, and that no child-facing kid button is ever disabled; the old CSS fails 34 of the new checks. SPEC 3.2 and changelog 1.87. Verified with make test (full) and, after review fixes and the merge with main, tsc plus the styles, text and check-rows vitest files.
<!-- SECTION:FINAL_SUMMARY:END -->
