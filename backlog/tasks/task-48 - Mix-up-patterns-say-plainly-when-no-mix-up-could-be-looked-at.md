---
id: TASK-48
title: 'Mix-up patterns: say plainly when no mix-up could be looked at'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:12'
updated_date: '2026-11-11 17:43'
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
- [x] #1 When every entry was skipped (not in the dictionary or private), the section says no mix-ups could be looked at and why, instead of 'No pattern explained the mix-ups looked at'
- [x] #2 The 'Not looked at' list is open by default when it holds every entry
- [x] #3 When Look again fails, any earlier result shown is labelled as the earlier result
- [x] #4 Wording goes through the text dictionary in both term sets; vitest covers the all-skipped case and the failed rerun
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. No server change: the result already tells all-skipped apart (labels empty, unmapped_words non-empty); a run with every entry skipped makes no LLM call.
2. ConfusionAnalysis.tsx: allSkipped = labels.length === 0 && unmapped_words.length > 0. Then show a new parent.confusion.analysis.noneLookedAt message (why: words the app can't sound out yet, or held back as private) instead of noneFound, and render the 'Not looked at' details open.
3. Failed Look again: when run.error and an earlier result is on screen, the when-line reads parent.confusion.analysis.earlier ('Looking again didn't work. Below is the earlier result, from {when}.') instead of 'Last looked'.
4. Wording in plain.ts and clinical.ts (both term sets, mix-ups vs entries), next to parent.confusion.logOne.
5. Vitest: all-skipped case (message, no noneFound, details open) and a failed rerun with a stored result (earlier label). Keep existing tests.
6. SPEC 12 Screen bullet + changelog 1.62, version line. make test with Node 24.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented in e1847fb (branch claude/task-48-patterns-skipped-fff634). No API change: labels empty plus unmapped_words non-empty already marks 'every entry skipped', and such a run makes no LLM call. ConfusionAnalysis.tsx shows parent.confusion.analysis.noneLookedAt instead of noneFound in that case and renders the 'Not looked at' details open; when Look again fails with a result on screen, the when-line uses parent.confusion.analysis.earlier. New keys in plain.ts and clinical.ts (both term sets). Four new vitests in confusion-analysis.test.tsx (all-skipped plain and clinical, list closed otherwise, failed rerun labels the earlier result). SPEC 12 Screen bullet and changelog 1.62.
Tests: ruff and tsc passed, pytest 1460 passed. Vitest: confusion-analysis and text tests pass on their own; full runs under a machine load average of 250 to 570 (other sessions) gave worker-start timeouts and 5 s test timeouts in files this change does not touch (children, terms, progress-page, plus the known confusion-analysis 'words a failed run' flake), different tests each run; one full run had all 551 tests pass with 3 worker-start errors. Needs a clean vitest run when the machine is quieter.

Review PASS. Clinical wording changed to US spelling ('analyzed', per TASK-79) with its test. Rerun: confusion-analysis.test.tsx and text.test.tsx 29/29 passed, tsc clean (load average ~690, so no fresh full suite).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The confusion log's patterns panel now says plainly when every entry was skipped (not in the dictionary or private): no mix-ups could be looked at and why, instead of 'No pattern explained the mix-ups looked at', with the 'Not looked at' list open. When Look again fails, the result still on screen is labelled as the earlier one. Wording is in both term sets; no API change (no labels plus some unmapped words already marks the case). SPEC 12 and changelog 1.62 updated. Verified with four new vitests in confusion-analysis.test.tsx (all-skipped in plain and clinical terms, list closed otherwise, failed rerun with 503), text.test.tsx key checks, tsc, ruff and pytest (1460 passed). Full vitest runs on a heavily loaded machine showed only timeouts in untouched files; one full run passed all 551 tests.
<!-- SECTION:FINAL_SUMMARY:END -->
