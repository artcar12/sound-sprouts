---
id: TASK-56
title: >-
  Look for patterns: disabled with a reason at zero mix-ups, link to lists when
  unavailable
status: To Do
assignee: []
created_date: '2026-11-11 16:42'
labels:
  - frontend
  - ux
dependencies: []
priority: medium
ordinal: 64000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 6). With no mix-ups logged, Look for patterns still runs and returns an avoidable server error (ConfusionAnalysis.tsx). When analysis is unavailable (no LLM configured, as on production today) the message mentions picking goals from lists but gives no link. Sibling of TASK-48 (same panel, different states).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 With zero entries the button is disabled and the panel says to log a first mix-up
- [ ] #2 The analysis-unavailable message includes a link to pick goals from lists for this child
- [ ] #3 Wording via the text dictionary in both term sets; vitest covers both states
<!-- AC:END -->
