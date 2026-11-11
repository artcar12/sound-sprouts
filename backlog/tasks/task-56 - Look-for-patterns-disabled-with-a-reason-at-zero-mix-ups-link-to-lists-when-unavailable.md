---
id: TASK-56
title: >-
  Look for patterns: disabled with a reason at zero mix-ups, link to lists when
  unavailable
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-11 16:42'
updated_date: '2026-11-11 18:34'
labels:
  - frontend
  - ux
dependencies: []
priority: medium
ordinal: 64000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 6). With no mix-ups logged, Look for patterns still runs and returns an avoidable server error (ConfusionAnalysis.tsx). When analysis is unavailable (no LLM configured, as on production today) the message mentions picking goals from lists but gives no link. Sibling of TASK-48 (same panel, different states).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 With zero entries the button is disabled and the panel says to log a first mix-up
- [ ] #2 The analysis-unavailable message includes a link to pick goals from lists for this child
- [ ] #3 Wording via the text dictionary in both term sets; vitest covers both states
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. ConfusionPage passes the entry count only once the log has loaded (undefined while loading), so the panel doesn't flash a zero state.
2. AnalysisPanel: with zero entries, disable the run button and show a term-set hint (plain: log a first mix-up; clinical: log a first entry), linked to the button with aria-describedby.
3. When a run fails with analysis_llm_not_configured or analysis_llm_unavailable (503), show a link to /parent/children/{id}/goals/new under the error banner (shared key in text/parent/confusion.ts).
4. Keep edits off the result and failed-rerun display (TASK-48 owns those). Text edits additive.
5. Vitest: zero-entries state in both term sets, lists link on not-configured; existing run tests seed one entry. make test; SPEC 12 note + changelog.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented on branch claude/task-56-patterns-zero-febe96.
- ConfusionPage passes entries.data?.length (undefined while loading) so the zero state never flashes during load.
- AnalysisPanel: logged === 0 disables Look for patterns and shows parent.confusion.analysis.needEntries (term-set key in plain.ts and clinical.ts), tied to the button by aria-describedby.
- A run refused with analysis_llm_not_configured or analysis_llm_unavailable shows a link to /parent/children/{id}/goals/new under the error banner (shared key parent.confusion.analysis.pickFromLists). 502 invalid reply gets no link (a retry may work).
- vitest: zero state in both term sets (no POST made), not-configured link and navigation, no link on 502; existing run tests seed one entry via LOGGED.
- SPEC 12 screen bullet + changelog 1.62.
- make test: ruff, pytest 1460 passed, tsc clean. vitest workers timed out under machine load (load avg ~400); every file passed when rerun in smaller batches.
- Possible merge overlap with TASK-48: the run button was reflowed to multi-line props and the link sits right after the run ErrorBanner.
<!-- SECTION:NOTES:END -->
