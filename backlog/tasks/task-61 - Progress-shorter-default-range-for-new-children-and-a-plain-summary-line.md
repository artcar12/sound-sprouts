---
id: TASK-61
title: 'Progress: shorter default range for new children and a plain summary line'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:43'
updated_date: '2026-11-11 19:16'
labels:
  - frontend
  - ux
dependencies: []
priority: medium
ordinal: 69000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 11). The progress page defaults to 12 weeks, so a new family sees a single dot, and there is no plain-language summary before the charts. Done TASK-38 covered chart mechanics, not this.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 With little history the default range is about 4 weeks by day; longer histories keep the current default
- [x] #2 A one-line summary above the charts states sessions, scored tries this week and what is being practised
- [x] #3 Wording via the text dictionary; vitest covers short and long history defaults and the summary
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. API: ChildProgress gains first_practice (date of the child's first logged attempt ever, in the request tz, null when none), one MIN query; pytest; make types.
2. ProgressPage: weeks state starts unchosen; the first load uses DEFAULT_WEEKS (12); when it answers, little history (first_practice null or on/after the Monday that starts the 4-week range) switches to 4 weeks by day, otherwise 12 stays without a refetch. Charts wait for that choice so 12 weeks never flashes. A picked range always wins. ChildPage PDF link keeps DEFAULT_WEEKS.
3. Summary line above the charts: sessions and scored tries this week (volume periods from this Monday, works for day and week grouping) and the active targets named via targetTitle; wording in text/parent/progress.ts with plurals, additive keys only.
4. Vitest: short history opens on 4 weeks by day, long history keeps 12 with one request, a picked range wins, summary text incl. no-targets and singular forms; pytest for first_practice.
5. SPEC progress section + changelog; make test.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implementation (implementer session): API ChildProgress.first_practice (app/reports/progress.py _first_practice: MIN(Attempt.created_at) over the child's sessions, any try incl. listening, converted to the request tz; null before any). Screen: ProgressPage keeps picked=null until the parent picks; the loader asks for DEFAULT_WEEKS (12) first and, when openingWeeks(first_practice) says 4 (null, or on/after the Monday that starts the 4-week range), asks again for 4 by day before returning, so nothing is drawn on the 12-week data first; a picked range always wins; the select and PDF link follow the range shown. ChildPage PDF link unchanged (DEFAULT_WEEKS). Summary line above the charts: thisWeek() sums volume periods from this Monday (works for day and week grouping), active targets named with targetTitle joined by common.listSep, plural keys parent.progress.summarySessions/summaryTries, summaryWeek, summaryPractising, summaryNothing (additive in text/parent/progress.ts). Tests: pytest test_first_practice_is_the_first_try_ever_on_the_local_calendar; vitest long history (one request, 12), short and no history (4 by day, two requests, PDF link follows), picked range wins, openingWeeks and thisWeek units, summary text plural/singular/nothing with a fixed Date. SPEC 14 (response field, opening range, summary line) and changelog 1.62. Trade-off for review: a short-history open costs two progress requests (12 then 4); a long-history open costs one as before. Version 1.62 may collide with other branches' SPEC bumps at merge.

Validation: make test: ruff clean, pytest 1461 passed, tsc clean; vitest hit worker-start timeouts under load (many sessions testing), so the 39 files were run in batches with --maxWorkers 1-2 and --testTimeout 30000: all 39 files, 610 tests passed (495 + 111 + 4). No test failed on an assertion.

Review fix (mechanical, no re-review): US spelling in the new strings, key and SPEC text (Practicing {targets}, No sounds to practice yet, summaryPracticing), tests updated. Merged local main; SPEC conflict resolved keeping every changelog entry, this one renumbered 1.67 and the version line 1.67. After merge: make types unchanged, tsc clean, vitest progress-page, progress, text, children: 4 files, 57 tests passed, no Errors line.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Progress opens on the last 4 weeks by day for a child whose first logged try is recent or missing, and on 12 weeks otherwise, without drawing the longer range first; a picked range wins. The progress API answers first_practice (first try ever, in the request zone) for that. A plain line above the charts gives this week's sessions and scored tries and names the active targets, worded through the text dictionary with plurals. SPEC 14 and changelog 1.67. Verified with pytest (test_first_practice..., full suite 1461 passed), tsc, and vitest covering long, short and no history openings, a picked range, openingWeeks/thisWeek units and the summary wording (all 39 files passed before the merge; touched files 57 tests passed after it).
<!-- SECTION:FINAL_SUMMARY:END -->
