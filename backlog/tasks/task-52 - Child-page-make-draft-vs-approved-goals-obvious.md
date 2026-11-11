---
id: TASK-52
title: 'Child page: make draft vs approved goals obvious'
status: To Do
assignee: []
created_date: '2026-11-11 16:42'
labels:
  - frontend
  - ux
dependencies: []
priority: high
ordinal: 60000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 2). Parents can't tell a draft goal from one in practice: both sit in one list with same-size pills, and the next-step banner disappears once any goal is approved, so a later draft goes unnoticed (the owner hit this on 2026-11-11). Builds on TASK-32.1.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Goals on the child page are grouped as waiting for review (drafts) and added to practice (approved)
- [ ] #2 Drafts are labelled as not practised yet, and the approve button reads as approving and adding to practice
- [ ] #3 The next-step prompt shows for a pending draft even when another goal is already approved
- [ ] #4 Wording via the text dictionary in both term sets; vitest covers the grouping and the later-draft prompt
<!-- AC:END -->
