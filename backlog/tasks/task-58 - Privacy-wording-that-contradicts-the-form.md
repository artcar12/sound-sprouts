---
id: TASK-58
title: Privacy wording that contradicts the form
status: To Do
assignee: []
created_date: '2026-11-11 16:43'
labels:
  - frontend
  - copy
  - privacy
dependencies: []
priority: medium
ordinal: 66000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 8). The child name hint says the app stores nothing else that identifies the child, directly above Date of birth (text/parent/childForm.ts); household words say nobody else sees them, though SLP reports and listener checks can share them.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The name and date-of-birth hints are accurate together (first name only; date of birth used to pick age-appropriate practice)
- [ ] #2 The household words intro says accurately who can see them
- [ ] #3 Wording matches the privacy policy draft (web/src/text/policy.ts); text.test.tsx passes
<!-- AC:END -->
