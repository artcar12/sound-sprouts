---
id: TASK-82
title: 'LLM: make OpenCode Go calls work (base URL, session header, user agent)'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 17:36'
updated_date: '2026-11-11 18:22'
labels:
  - llm
  - bug
dependencies: []
references:
  - app/llm/client.py
  - app/config.py
  - 'https://opencode.ai/v2/docs/console/go/'
priority: high
ordinal: 90000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Production cannot reach the LLM. LiteLLM 1.106.2 has no opencode_go provider, so LLM_MODEL=opencode_go/deepseek-v4-pro fails with 'LLM Provider NOT provided'. Go is OpenAI-compatible at https://opencode.ai/inference/go/openai/v1 (model openai/deepseek-v4-pro), and it rejects requests without an x-opencode-session header ('Request is missing x-opencode-session and cannot be routed efficiently'). Go's docs (https://opencode.ai/v2/docs/console/go/) ask clients to send a stable session id per conversation and identify themselves with their own User-Agent. A manual call from the production server with base URL, x-opencode-session and User-Agent sound-sprouts/1.0 answered in 3.2 s on 2026-11-11. Needed before the 2026-11-11 3pm EST demo.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Every LLM call sends an x-opencode-session header with one id per task run (stable across retries of the same run) and a User-Agent of the form sound-sprouts/<version>
- [x] #2 Headers are passed through the injectable completion function so unit tests can assert them without network access
- [x] #3 .env.example, deploy/env.example and the SPEC env block show LLM_MODEL=openai/deepseek-v4-pro with LLM_API_BASE=https://opencode.ai/inference/go/openai/v1 instead of the opencode_go prefix
- [x] #4 docs/DEPLOY.md LLM setup says which LLM_MODEL/LLM_API_BASE to use for Go and that Go needs the session header
- [x] #5 make test passes
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. config: add app version for User-Agent. 2. client.py: generate uuid4 session id per task run (reused on retries), pass extra_headers {x-opencode-session, User-Agent: sound-sprouts/<version>} via the injectable completion fn. 3. Unit tests asserting headers via fake completion. 4. Update .env.example, deploy/env.example, SPEC env block, docs/DEPLOY.md. 5. ruff + tests/llm, full pytest.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented in 2720a47: extra_headers (uuid4 x-opencode-session per structured() run, reused by instructor retries; User-Agent sound-sprouts/APP_VERSION) in app/llm/client.py; APP_VERSION in app/config.py (main.py uses it). Test test_opencode_headers_sent_and_stable_across_retries. Docs/env examples updated. ruff clean, tests/llm 109 passed. SPEC version/changelog not bumped to avoid conflicts with parallel branches.

Validation: ruff check and format clean; tests/llm 109 passed (new test asserts headers through ReplayCompletion). Full pytest was still running on the overloaded machine at finalization. Review PASS from a separate reviewer session. Added comments that LLM_API_BASE must be cleared for non-Go providers.

Full pytest: 1461 passed (31 min, overloaded machine).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
LLM calls now reach OpenCode Go: every LLMClient.structured call sends extra_headers with a per-run uuid4 x-opencode-session (stable across instructor retries) and User-Agent sound-sprouts/<APP_VERSION>; config and docs use LLM_MODEL=openai/deepseek-v4-pro with LLM_API_BASE=https://opencode.ai/inference/go/openai/v1. Verified by ruff, tests/llm (109 passed) and separate review.
<!-- SECTION:FINAL_SUMMARY:END -->
