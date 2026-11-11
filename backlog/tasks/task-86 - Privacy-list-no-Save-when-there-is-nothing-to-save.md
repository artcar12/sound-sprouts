---
id: TASK-86
title: 'Privacy list: no Save when there is nothing to save'
status: To Do
assignee: []
created_date: '2026-11-11 19:05'
labels:
  - frontend
  - ux
dependencies: []
references:
  - .agent-runs/REVIEW-ux2-synthesis.md
priority: high
ordinal: 94000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review round 2 synthesis 2026-11-11 (.agent-runs/REVIEW-ux2-synthesis.md, item 4), from screenshots 37. A solid green Save the list sits next to 'The list is empty.' File: parent/PrivacyPage.tsx.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Save the list is disabled with a visible reason (TASK-49 pattern) when the list is unchanged
- [ ] #2 While the list is empty, Add a name is the primary action
- [ ] #3 Tests cover the change; make test passes
<!-- AC:END -->
