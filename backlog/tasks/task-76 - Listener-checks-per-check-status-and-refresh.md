---
id: TASK-76
title: 'Listener checks: per-check status and refresh'
status: To Do
assignee: []
created_date: '2026-11-11 16:59'
labels:
  - frontend
  - ux
dependencies: []
priority: low
ordinal: 84000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 26). The listener (intelligibility) checks page doesn't show where each check stands or when answers arrive (IntelligibilityPage.tsx).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each check shows a status: needs recording, ready to share, waiting for answers, answers received
- [ ] #2 A check-for-answers action refreshes without a reload, and a failed link copy shows a visible message
- [ ] #3 Picture naming items show one picture at a time
- [ ] #4 Vitest covers each status and the refresh
<!-- AC:END -->
