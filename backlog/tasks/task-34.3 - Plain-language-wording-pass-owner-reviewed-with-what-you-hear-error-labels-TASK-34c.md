---
id: TASK-34.3
title: >-
  Plain-language wording pass, owner-reviewed, with what-you-hear error labels
  (TASK-34c)
status: To Do
assignee: []
created_date: '2026-11-07 01:16'
labels:
  - frontend
  - ux
dependencies:
  - TASK-34.1
  - TASK-34.2
parent_task_id: TASK-34
ordinal: 38000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Last step of TASK-34 (read its plan, section 4). Once the wording is in the dictionary (TASK-34a) and reference names have plain forms (TASK-34b), the plain set still mostly holds today's SLP-flavoured wording. The clearest example from the TASK-8 walkthrough: after Close or Not yet, the optional What did you hear? panel lists process names a parent can't match to what they heard. This ticket rewrites the plain wording for a parent using the app cold. Kid-mode text is not reworded. The rewrite is a draft for the owner: nothing is committed until they have reviewed it.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Plain-language labels for error types say what the parent would hear (for example says t for k, tat for cat), and clinical mode still shows the process name
- [ ] #2 A review table (screen, key or YAML field, current text, proposed plain text, clinical text, plus a short style guide) is delivered in the shared session notes folder and the owner reviews it before any wording is committed
- [ ] #3 Only owner-approved wording is applied, covering the plain dictionary set and the YAML plain fields; kid-mode text is unchanged
- [ ] #4 Tests that assert parent-facing text are updated to the approved wording and make test passes
<!-- AC:END -->
