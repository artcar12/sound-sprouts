---
id: TASK-22
title: Release gate for other families
status: To Do
assignee: []
created_date: '2026-11-05 19:30'
updated_date: '2026-11-05 19:38'
labels: []
milestone: m-4
dependencies: []
references:
  - docs/SPEC.md
ordinal: 22000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Everything required before inviting other households (SPEC.md section 18 release gate), plus the second restore test from section 19.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Data export and delete per household and per child
- [ ] #2 Recording retention controls
- [ ] #3 Privacy policy and terms published
- [ ] #4 Children's-privacy obligations (COPPA) reviewed
- [ ] #5 LLM provider switched to Anthropic or another provider with acceptable data terms
- [ ] #6 Restore test repeated before inviting anyone
- [ ] #7 Once every item above is done, signup or an invite path for other households is opened (signup stays closed until then, SPEC.md section 18)
<!-- AC:END -->
