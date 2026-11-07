---
id: TASK-34.2
title: >-
  Plain and clinical names for reference data, with a terms toggle in Settings
  (TASK-34b)
status: To Do
assignee: []
created_date: '2026-11-07 01:16'
labels:
  - frontend
  - backend
  - ux
dependencies:
  - TASK-34.1
parent_task_id: TASK-34
ordinal: 37000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Second step of TASK-34 (read its plan). Parents see clinical names they can't map to anything: process names (Velar fronting), approach names, phonemes as /ipa/, levels (Isolation), target kinds. Processes, approaches and phonemes are defined in content/*.yaml and reach the UI through GET /api/reference and the ReviewRef names inside targets and goals; levels, kinds, positions and activities are engine enums. The plan puts plain forms where each thing is defined (YAML fields served by the API for the first group, dictionary term keys for the second) and adds the switch as a terms key on the TASK-31 display settings (see TASK-31 implementation notes for how to add a key). Stored ids, the engine and LLM prompts stay clinical. Plain values here are a first draft; TASK-34c's owner-reviewed pass refines them.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Reference-data names and descriptions shown to parents (processes, approaches, levels, target kinds, phonemes) have a plain-language form and a clinical form
- [ ] #2 A process, approach or consonant phoneme without its plain form fails reference validation at startup, and a pytest covers it
- [ ] #3 Plain forms reach every place a name shows: reference lookups and the ReviewRef names in targets, goals and recording needs
- [ ] #4 Plain language is the default for new and existing households; a toggle on the Settings screen switches to clinical terms immediately, without a reload, and the choice persists per household
- [ ] #5 Stored ids, engine behavior and LLM prompts are unchanged
- [ ] #6 Tests cover the default, both states, the immediate switch and persistence; SPEC sections 5 and 6 and the changelog reflect the fields and the setting as shipped
<!-- AC:END -->
