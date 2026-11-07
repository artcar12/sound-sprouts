---
id: TASK-34.4
title: >-
  Server-sent text through the dictionary (HTTP error details, planner skip
  reasons, LLM unmapped reasons)
status: To Do
assignee: []
created_date: '2026-11-07 01:33'
labels:
  - frontend
  - backend
  - ux
dependencies: []
parent_task_id: TASK-34
ordinal: 39000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Follow-up to TASK-34. TASK-34.1 moved every string the frontend writes into the text dictionary (web/src/text, SPEC 3.1), but by the owner's decision text the server sends was left out: about 50 HTTPException details, the planner's skip reasons and the LLM's unmapped reasons are still English written in app/ and shown as sent. So they can't follow the plain/clinical terms toggle (TASK-34.2) or a later language swap, and they read in clinical terms even when the rest of the UI is plain. The client-side error fallbacks in web/src/api/hooks.ts use the dictionary's default set outside React for the same reason.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Server responses that a parent sees carry a stable code plus parameters (alongside the English detail for logs and old clients), and the frontend renders them from dictionary keys
- [ ] #2 Planner skip reasons and LLM unmapped reasons are shown through the dictionary, in the active term set
- [ ] #3 The missing-key test covers the new keys, and a test fails if the server sends a code the dictionary has no key for
<!-- AC:END -->
