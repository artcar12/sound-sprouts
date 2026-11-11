---
id: TASK-65
title: 'Child page as a daily hub: actions first, setup collapsed'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:51'
updated_date: '2026-11-11 19:04'
labels:
  - frontend
  - ux
dependencies: []
priority: medium
ordinal: 73000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 15). The child page is a long stack with practice settings and approach above goals, mix-ups and checks, so the everyday actions are buried. TASK-50 orients a new parent once; this helps every visit.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Under the child's name, quick actions appear first: practise now, log a mix-up, review drafts (with a count), see progress
- [x] #2 Current practice summary follows; practice settings and approach collapse under a Practice setup section, with any warnings still visible when collapsed
- [x] #3 Layout works at 375px wide and keyboard and screen-reader order matches the visual order
- [x] #4 Vitest covers the action order, the draft count and the collapsed setup with a warning
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Keep the page head (name + Start practice, TASK-63's ground) untouched; Start practice is the first quick action.
2. Add a QuickActions nav right under the name and age line: Log a mix-up, Review drafts (N) (hidden at 0; one draft links to it, several to the goals section), See progress.
3. Reorder by moving whole section elements: next step, suggestions, targets (current practice summary), then a new PracticeSetup section, then goals, mix-ups, intelligibility, auto-assist, data, remove.
4. PracticeSetup: heading, a one-line summary (approach + settings source) and the band warnings (MovedNotice, BandOffer) always visible; a native <details> (closed by default) holds the settings panel (extracted unchanged into SettingsSection) and ApproachSection.
5. Additive text keys in text/parent/childPage.ts; styles for .quick-actions and .practice-setup, working at 375px.
6. Vitest: action order, draft count and links, setup collapsed with a band warning visible; scope the existing See progress test to the targets panel.
7. SPEC: describe the child page layout, changelog entry. make test.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented in 3a0ff72 (ChildPage.tsx, styles.css, text/parent/childPage.ts, SPEC 7 + changelog 1.62).

What moved in ChildPage.tsx (whole elements, no edits inside them):
- Page head (h1 + Start practice) and the age line: untouched, still first. Start practice is the first quick action (TASK-63 owns that link).
- New QuickActions nav right after the age line: Log a mix-up, Review drafts (N) (hidden at 0; one draft links to /parent/goals/<id>, several to #child-goals), See progress.
- NextStep and SuggestionsSection: unchanged, still before the targets.
- TargetsSection moved up, from after GoalsSection to right after SuggestionsSection.
- MovedNotice and BandOffer moved from under the age line into PracticeSetup's always-visible warnings slot.
- The inline Practice settings <section> was extracted verbatim into SettingsSection; it and ApproachSection (untouched, TASK-57) sit inside PracticeSetup's <details>, closed by default.
- GoalsSection (untouched, TASK-52) moved down to after PracticeSetup, wrapped in <div id="child-goals" class="anchor">.
- Confusion, intelligibility, auto-assist, data export, remove: unchanged order.

Text keys added (additive): parent.childPage.quickActionsAria, reviewDrafts, setupTitle, setupSummary, setupShow. Quick action labels reuse parent.confusion.logOne and parent.progress.open, so they follow both term sets.

Tests: new web/src/parent/child-hub.test.tsx (action order, draft count and links, section order, setup folded, moved notice and band offer outside the fold). progress-page.test.tsx's 'is linked from the child page' now scopes See progress to the Targets region, since the quick actions add a second one.

Checks: ruff ok, pytest 1460 passed, tsc ok, vitest all 40 files passed (run in batches, since under the machine's load many forks workers timed out on start; no test failures).

Open points for review: Start practice stays in the page head, not inside the nav, to keep TASK-63's edit merge-clean. Review drafts is hidden with no drafts rather than shown as (0). SPEC version 1.62 may collide with parallel tasks at merge.

Review: PASS (Backlog review session). Verification behind AC3: DOM order (which is the keyboard and screen-reader order, with no CSS reordering) is asserted by child-hub.test.tsx; the 375px fit rests on the reviewed CSS (.quick-actions flex-wrap, flex 1 1 9rem) and was not checked in a real browser.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The child page is now a daily hub. Under the name: Start practice in the page head, then a Quick actions row (Log a mix-up, Review drafts (N) while drafts exist, See progress). Next come the next-step and suggestions panels, then what the child is practising, then Practice setup, then goals and the logs. Practice setup keeps the approach, the settings source and the age-band notices visible, with the settings and approach panels in a fold that starts closed. Sections were moved whole so TASK-52, 57 and 63 merge cleanly. SPEC 7 and changelog 1.62 describe the layout. Verified with child-hub.test.tsx (action order, draft count and links, section order, folded setup with the moved notice and band offer visible), ruff, pytest (1460 passed), tsc and vitest (all 40 files passed, run in batches under load). Reviewer passed it.
<!-- SECTION:FINAL_SUMMARY:END -->
