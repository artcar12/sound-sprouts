---
id: TASK-20
title: Auto-assist scoring with agreement check
status: To Do
assignee: []
created_date: '2026-11-05 19:30'
labels: []
milestone: m-3
dependencies:
  - TASK-19
references:
  - docs/SPEC.md
ordinal: 20000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Optional per-child pronunciation assessment that suggests a score to the parent (SPEC.md section 15). The parent tap stays the score of record; auto-assist never gives child-facing feedback.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Auto suggestions show to the parent with an agreement score (percent agreement and Cohen's kappa) per child (Stage 4 done when)
- [ ] #2 Auto-assist never produces child-facing feedback
<!-- AC:END -->
