---
id: TASK-75
title: 'Words page: search first, filters, no results and show more'
status: To Do
assignee: []
created_date: '2026-11-11 16:58'
labels:
  - frontend
  - ux
dependencies: []
priority: low
ordinal: 83000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 25). On Words and pictures, search is the last section and results silently cap at 40 (WordsPage.tsx LIST_LIMIT).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Search is at the top of the page
- [ ] #2 Results say when nothing matched and offer to show more when over the limit
- [ ] #3 Simple filters (e.g. needs a picture, needs a recording) narrow the list
- [ ] #4 Vitest covers search, empty results and show more
<!-- AC:END -->
