---
id: TASK-17
title: Progress views
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:30'
updated_date: '2026-11-08 05:16'
labels: []
milestone: m-2
dependencies: []
references:
  - docs/SPEC.md
ordinal: 17000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Parent dashboard progress (SPEC.md section 14): accuracy over time per target and level, error-type trends, practice volume, intelligibility trend, using Recharts.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Per-child charts show accuracy per target and level over time, error-type trends, practice volume and intelligibility trend
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Pure aggregation in app/engine/trends.py (no DB): buckets (day or ISO week, in a given IANA time zone), accuracy points per target, level and bucket via scoring.weighted_accuracy, error-type counts per bucket, practice volume per bucket, intelligibility points from rated probes.
2. DB loader and response models in app/reports/progress.py (child_progress), reusable by the TASK-18 PDF builder; accuracy recomputed from attempts on read, close_weight from the child's approach config.
3. One endpoint GET /api/children/{child_id}/progress?from&to&group&tz (ChildDep, default the last 12 weeks to today, weekly), new 422 code progress_range_invalid.
4. Tests first: engine unit tests (tests/engine/test_trends.py), API tests (tests/api/test_progress.py: each series, range and grouping, exposures unscored, isolation, no probe item or heard text in the response).
5. Frontend: Recharts 3.10.1 + react-is pinned with npm install --before=2026-10-24; ProgressPage at /parent/children/:id/progress linked from the child page, four chart panels with empty states, level-change markers, accessible data lists; plain and clinical keys; vitest.
6. SPEC 14 decisions, response shapes, 1.40 changelog; make types; make test; commit; finalize.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions:
- One endpoint, GET /api/children/{child_id}/progress?start&end&group&tz, answering ChildProgress with every series; aggregation is pure in app/engine/trends.py, the DB loader and models in app/reports/progress.py (child_progress) so TASK-18 calls it server side. Shapes are in SPEC 14.
- Range: whole days in the tz the client sends (browser zone; default UTC); default end today, start the Monday 11 weeks before (12 whole weeks); max 731 days; 422 progress_range_invalid / unknown_timezone.
- Grouping: week (Mon-Sun, default) or day; screen uses day for 4 weeks, week otherwise. Errors and volume are zero-filled over every period.
- Accuracy per (target, period, level), weighted with the child's approach close_weight (default 0.5), exposures and target-less attempts dropped. Targets listed: active ones plus any with points or level changes in range.
- Error trend from attempts' error_process_id only (Close/Not yet), with missed and untagged counts; confusion log entries are not in it.
- Volume: sessions with at least one attempt logged, by started_at; scored attempts and exposures by created_at.
- Intelligibility: rated probes recorded in range, pooled from verdicts via understood_counts; unrated left out; no item words or heard text; rater_relation kept (SPEC 13 says graph it with relation).
- Charts: Recharts 3.10.1 + react-is 19.3.1 (peer), pinned with npm install --before=2026-10-24. Own ChartBox width measure instead of ResponsiveContainer so jsdom renders real SVG; five chart color tokens validated for CVD separation and 3:1 on --panel, added to styles.test pairs; every chart has a Show the numbers table.
Validation: make test green (ruff; pytest 1197 passed; tsc; vitest 27 files, 452 passed); make types regenerated; visual check in the browser pane against a scratch DB with fake data at desktop and 375px (no horizontal scroll).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Progress views per child (SPEC 14): new GET /api/children/{child_id}/progress (accuracy per target and level with level-change marks, error-type trend, practice volume, intelligibility trend; date range, day/week grouping, time zone), computed on read in app/engine/trends.py via app/reports/progress.child_progress for reuse by the TASK-18 PDF; ProgressPage at /parent/children/:id/progress with four Recharts panels, empty states and numbers tables, linked from the child page; plain and clinical keys; SPEC 14, 13, 3.2 and 1.40 changelog. Verified with new engine, API (incl. isolation and redaction) and vitest suites and a full green make test.
<!-- SECTION:FINAL_SUMMARY:END -->
