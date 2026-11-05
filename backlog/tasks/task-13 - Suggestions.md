---
id: TASK-13
title: Suggestions
status: To Do
assignee: []
created_date: '2026-11-05 19:29'
updated_date: '2026-11-05 19:38'
labels: []
milestone: m-1
dependencies:
  - TASK-12
references:
  - docs/SPEC.md
ordinal: 13000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Scheduler and analysis suggestions (level_up, step_back, resolved, mention_to_slp) shown to the parent with approve and dismiss (SPEC.md sections 10, 11, 14). Nothing is applied without parent approval except Cycles rotation.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Suggestions are created whenever evaluate runs: on POST /sessions/{id}/end and on the stale-session auto-close when a new session starts (SPEC.md section 10); they are shown behind the parent gate and on the dashboard, approving one applies it with a LevelChange, and dismissing records resolved_at
<!-- AC:END -->
