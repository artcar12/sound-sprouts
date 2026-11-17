---
id: TASK-28
title: 'Open item: starting LLM model'
status: To Do
assignee:
  - '@arthur'
created_date: '2026-11-05 19:30'
updated_date: '2026-11-17 00:43'
labels:
  - open-item
milestone: m-0
dependencies:
  - TASK-5
documentation:
  - doc-1
ordinal: 28000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
SPEC.md section 22: "LLM model: pick the starting model on the Go plan from the eval results, after confirming the Go plan's terms allow API calls from LiteLLM outside the opencode CLI."
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Go plan terms confirmed to allow LiteLLM API calls outside the opencode CLI
- [ ] #2 Starting LLM_MODEL chosen from make llm-eval results and recorded
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-11-11 owner decision: keep opencode_go/deepseek-v4-pro while only the owner's household uses the app; switch to a provider with acceptable data terms before signup opens (TASK-22 #5).

2026-11-11: production has no LLM configured; mix-up pattern analysis answers 503 analysis_llm_not_configured. LLM_MODEL and LLM_API_KEY need setting in /etc/sound-sprouts/.env for the keep-DeepSeek decision to take effect.

TASK-109 (2026-11-16): docs/SPEC.md moved into Backlog as doc-1; "SPEC.md section n" above means doc-1 section n.
<!-- SECTION:NOTES:END -->
