---
id: TASK-10
title: Confusion log analysis and inconsistency flag
status: To Do
assignee: []
created_date: '2026-11-05 19:29'
labels: []
milestone: m-1
dependencies:
  - TASK-9
references:
  - docs/SPEC.md
ordinal: 10000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Turns confusion entries into ranked target suggestions (SPEC.md section 12 analysis steps 1 to 4, section 8 goal source 3). The LLM only labels substitutions and process ids; counting, ranking and the inconsistency check are deterministic.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 LLM labels each entry with substitutions and process ids restricted to reference ids; counting and ranking by entries explained are deterministic
- [ ] #2 Repeated meant words with differing heard forms past the configured threshold create a mention_to_slp suggestion
- [ ] #3 The three approaches all run end to end; the confusion log produces ranked target suggestions (Stage 2 done when)
<!-- AC:END -->
