---
id: TASK-5
title: LLM layer and eval harness
status: To Do
assignee: []
created_date: '2026-11-05 19:29'
updated_date: '2026-11-05 19:38'
labels: []
milestone: m-0
dependencies:
  - TASK-4
references:
  - docs/SPEC.md
ordinal: 5000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Lets a parent paste SLP goal text and get a draft goal mapped onto reference IDs, and lets the model be chosen on evidence. Implements SPEC.md section 8 (paste SLP goals source, proposal flow, rules) and section 16 (LiteLLM + instructor, config, eval, privacy redaction, supply chain, failure handling).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 LLM client uses LiteLLM + instructor with LLM_MODEL, LLM_API_KEY, LLM_API_BASE and per-task overrides from .env; the model is configurable without code changes
- [ ] #2 Output schemas are built at runtime from loaded reference IDs (Literal[*phoneme_ids] etc.); invalid replies are retried with validation errors at most twice; unmappable items are returned as not mapped rather than dropped
- [ ] #3 Redactor strips the child's name and nicknames, DOB and date-like strings, and the household redaction list; the parent sees and can edit the redacted text before anything is sent; the LLM receives age in months, never name or DOB; prompts and responses are logged with redacted text only
- [ ] #4 Paste-SLP-goals proposal endpoint returns a draft goal with targets, word lists from the bank, pair sets, age-norm flags and unmapped items, and returns a clear error when the LLM is unavailable while pick-from-lists keeps working
- [ ] #5 make llm-eval MODEL=... runs a fixture set of sample SLP goal texts and confusion entries and reports precision and recall per model
- [ ] #6 LLM output validation tests use recorded fixtures with no live calls in CI (section 20)
- [ ] #7 Regenerate makes a new draft goal from new or edited input and archives the old draft (SPEC.md section 8)
- [ ] #8 API lets the parent view and edit the per-household redaction list (SLP name, clinic, school, siblings) that the redactor uses
<!-- AC:END -->
