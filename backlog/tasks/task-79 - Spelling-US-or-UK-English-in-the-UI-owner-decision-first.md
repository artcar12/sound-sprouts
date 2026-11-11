---
id: TASK-79
title: 'Spelling: US or UK English in the UI (owner decision first)'
status: To Do
assignee: []
created_date: '2026-11-11 17:00'
updated_date: '2026-11-11 17:03'
labels:
  - frontend
  - copy
dependencies: []
priority: low
ordinal: 87000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 29). SPEC says US English only, but the text dictionary uses practise/practised/practising (15 hits in text/plain.ts alone).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Owner decision recorded: US or UK spelling
- [ ] #2 The text dictionary and SPEC use the chosen spelling consistently, both term sets
- [ ] #3 text.test.tsx passes; a test or lint check flags the other spelling of practise/practice
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-11-11 owner decision: US English spelling (practice for noun and verb), matching SPEC.
<!-- SECTION:NOTES:END -->
