---
id: TASK-48
title: 'Mix-up patterns: say plainly when no mix-up could be looked at'
status: To Do
assignee: []
created_date: '2026-11-11 16:12'
labels:
  - frontend
  - bug
dependencies: []
priority: low
ordinal: 56000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found in the 2026-11-11 Stage 1 walkthrough on the live site: with one logged mix-up whose word the app couldn't transcribe, the patterns section showed 'No pattern explained the mix-ups looked at.' plus a collapsed 'Not looked at' list. Nothing was actually looked at, so the owner read it as the analysis failing to find a pattern. Also, after a 503 (LLM not configured) on Look again, the old result stays on screen under the error without saying it is the earlier result.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 When every entry was skipped (not in the dictionary or private), the section says no mix-ups could be looked at and why, instead of 'No pattern explained the mix-ups looked at'
- [ ] #2 The 'Not looked at' list is open by default when it holds every entry
- [ ] #3 When Look again fails, any earlier result shown is labelled as the earlier result
- [ ] #4 Wording goes through the text dictionary in both term sets; vitest covers the all-skipped case and the failed rerun
<!-- AC:END -->
