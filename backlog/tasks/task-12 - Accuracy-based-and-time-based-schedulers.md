---
id: TASK-12
title: Accuracy-based and time-based schedulers
status: To Do
assignee: []
created_date: '2026-11-05 19:29'
labels: []
milestone: m-1
dependencies: []
references:
  - docs/SPEC.md
ordinal: 12000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Progression schedulers per SPEC.md section 11: registry, accuracy-based (traditional, minimal pairs) windowed by attempts per target, time-based Cycles with child-level rotation state and probes, manual override, and level offers limited to levels an activity in the approach supports (section 9).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Accuracy scheduler suggests level up at threshold over window_attempts scored attempts per target at the current level (close weighted by close_weight), step back below step_back_threshold, and shows needs N more tries until the window fills
- [ ] #2 Time-based scheduler rotates targets every rotate_every_sessions sessions using Child.scheduler_state and suggests looks resolved when the probe reaches resolved_threshold at the start of a new cycle
- [ ] #3 Scheduler decision tests (SPEC.md section 20) pass
- [ ] #4 The three approaches all run end to end (Stage 2 done when)
<!-- AC:END -->
