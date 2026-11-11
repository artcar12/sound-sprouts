---
id: TASK-95
title: '''Hide tips'' hides this tip, not all tips'
status: To Do
assignee: []
created_date: '2026-11-11 19:07'
labels:
  - frontend
  - ux
dependencies: []
references:
  - .agent-runs/REVIEW-ux2-synthesis.md
priority: medium
ordinal: 103000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review round 2 synthesis 2026-11-11 (.agent-runs/REVIEW-ux2-synthesis.md, item 13), from screenshots 22, 04. 'Hide tips' next to 'Got it' turns off getting-started tips for the whole household. Files: web/src/walkthrough.tsx, kid/KidMode.tsx (ScoringTips).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Tip cards offer 'Got it' (or Dismiss) for that tip only
- [ ] #2 Turning off all tips for the household is only in Settings, worded as such
- [ ] #3 Tests cover the change; make test passes
<!-- AC:END -->
