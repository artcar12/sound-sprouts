---
id: TASK-73
title: 'Paste SLP goals: readable redaction preview'
status: To Do
assignee: []
created_date: '2026-11-11 16:58'
labels:
  - frontend
  - ux
dependencies: []
priority: low
ordinal: 81000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 23). The redaction preview on Paste SLP goals shows server tokens such as [CHILD] (GoalFromText.tsx).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Redaction tokens are shown as plain chips (e.g. your child's name, 2 times) instead of raw tokens
- [ ] #2 Vitest covers the chip rendering for each token kind
<!-- AC:END -->
