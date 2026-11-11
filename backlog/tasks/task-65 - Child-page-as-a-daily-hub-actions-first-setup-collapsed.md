---
id: TASK-65
title: 'Child page as a daily hub: actions first, setup collapsed'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-11 16:51'
updated_date: '2026-11-11 17:11'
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
- [ ] #1 Under the child's name, quick actions appear first: practise now, log a mix-up, review drafts (with a count), see progress
- [ ] #2 Current practice summary follows; practice settings and approach collapse under a Practice setup section, with any warnings still visible when collapsed
- [ ] #3 Layout works at 375px wide and keyboard and screen-reader order matches the visual order
- [ ] #4 Vitest covers the action order, the draft count and the collapsed setup with a warning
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
