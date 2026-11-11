---
id: TASK-54
title: 'Goal review: Approve saves pending edits instead of being disabled'
status: To Do
assignee: []
created_date: '2026-11-11 16:42'
labels:
  - frontend
  - ux
dependencies: []
priority: high
ordinal: 62000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 4). Editing a draft disables Approve (GoalReview.tsx, disabled={dirty || ...}) until the parent finds the secondary Save, a trap TASK-49 would only explain.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 With unsaved edits, Approve saves them and then approves in one action; a save failure leaves the draft unapproved and shows the error
- [ ] #2 Approve with no edits behaves as today
- [ ] #3 Tests cover approve with pending edits, approve without edits and a failed save
<!-- AC:END -->
