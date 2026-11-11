---
id: TASK-83
title: Checkbox and radio sizing everywhere
status: To Do
assignee: []
created_date: '2026-11-11 19:04'
labels:
  - frontend
  - ux
dependencies: []
references:
  - .agent-runs/REVIEW-ux2-synthesis.md
priority: high
ordinal: 91000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review round 2 synthesis 2026-11-11 (.agent-runs/REVIEW-ux2-synthesis.md, item 1), from screenshots 17, 39. The pattern checkbox renders as a big square centred above its text and listener-check radios are huge with labels running together. Root cause is one CSS gap: no rule for input[type=checkbox|radio]. Files: web/src/styles.css, parent/ConfusionAnalysis.tsx, parent/IntelligibilityPage.tsx.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Checkboxes and radios render at about 24px with accent color, beside their label, on every parent screen
- [ ] #2 Pattern rows and listener-check radio rows use the label.check row layout
- [ ] #3 No visual regression in other forms (checked on a 390px phone width)
- [ ] #4 Tests cover the change; make test passes
<!-- AC:END -->
