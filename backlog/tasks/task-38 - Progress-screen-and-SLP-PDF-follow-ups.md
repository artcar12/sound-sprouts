---
id: TASK-38
title: Progress screen and SLP PDF follow-ups
status: To Do
assignee: []
created_date: '2026-11-09 02:26'
labels:
  - follow-up
dependencies: []
priority: low
ordinal: 46000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Low findings and notes left after the TASK-17 review (range b12fcf3..9c8deae, PASS) and the TASK-18 review (range 9c8deae..b7fab90, PASS). TASK-17:
1. web/src/parent/ProgressPage.tsx:36 and :321, SPEC 14 (five most frequent error types, the rest folded): MAX_ERROR_SERIES = SERIES.length - 1 shows only four; with exactly five types the fifth is drawn as "Everything else". The PDF folds at five (app/reports/charts.fold_top), so screen and PDF disagree.
2. web/src/parent/ProgressPage.tsx:189 vs :272: the chart and tooltip round accuracy to one decimal, the table to a whole percent (62.5% vs 63%).
3. web/src/styles.css --chart-other: #8f8477 copies the default style field-line literal, so in calm and plain styles it no longer equals that style field-line grey (SPEC 3.2).
4. tests/api/test_progress.py:89: only close_weight == 0.5 is asserted and every fixture uses 0.5, so a close_weight_for that ignored the config would pass (SPEC 20).
5. tests/engine/test_trends.py and tests/api/test_progress.py: no DST test (ProgressRange.utc_bounds on a 23 h and a 25 h day, an attempt in the repeated hour). Behaviour was checked by hand and is correct.
Notes: the progress range picker label ("Show") renders centred because it reuses .row wrap (cosmetic); the intelligibility chart x axis is categorical, not to scale; the Download PDF link is only on the progress page, not the child page.
TASK-18:
6. app/api/reports.py:55 and app/reports/slp_summary.py:595: when WeasyPrint or Pango cannot load, render_pdf raises ImportError or OSError and the route answers Starlette plain 500, so a plain <a download> link just fails. SPEC 14 Build and 3.1 (parent-facing errors carry a code). Will happen between the deploy that ships TASK-18 and the owner re-running install.sh.
7. app/reports/slp_summary.py:500-503: forms are counted before private heard forms are dropped, so a row can print under "3 or more different forms" with only 2 shown, and it differs from the analysis (which drops the whole entry when meant or heard is changed by the redactor). SPEC 14 Confusion highlights, SPEC 12 Privacy.
8. tests/api/test_slp_summary.py:116-150: no test that a labelled entry logged before the range is excluded from the recount, nor that a private heard form (a sibling name) is not printed. SPEC 20.
9. app/reports/slp_summary.py:288: SlpSummary.notes is never set or printed.
10. Household words (a pet name, SPEC 5.4) can appear as confusion meant or heard words in the PDF unless on the redaction list. Matches the SPEC 14 redactor rule, but the owner should decide whether to filter them.
11. SPEC 19 does not mention the CI apt step or the VM Pango packages (only SPEC 14 and DEPLOY.md do).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The progress screen error fold follows one shared rule with the PDF (five types, fold from the sixth), or SPEC 14 says four, and a test pins it with exactly five and six types
- [ ] #2 Chart, tooltip and table use the same accuracy rounding
- [ ] #3 --chart-other uses var(--field-line) (or SPEC 3.2 says it is a fixed grey), and the contrast test covers it in every style
- [ ] #4 An API test uses a fixture approach whose scheduler sets another close_weight (accuracy and time_based) and checks close_weight and a point accuracy
- [ ] #5 Regression tests cover a 23 h and a 25 h DST day for ProgressRange.utc_bounds and an attempt in the repeated hour
- [ ] #6 The PDF route answers a Problem 503 pdf_unavailable (server code plus text keys in both term sets) when WeasyPrint or Pango fail to load, with a test that monkeypatches the import to fail
- [ ] #7 The PDF confusion highlights drop entries whose meant or heard the redactor changes before counting forms, like the analysis
- [ ] #8 Tests cover a labelled entry before the range being excluded and a private heard form not printed
- [ ] #9 SlpSummary.notes is either used or removed
- [ ] #10 Owner decision recorded in SPEC 14 on whether household words are filtered from the PDF confusion words
- [ ] #11 SPEC 19 mentions the CI apt step and the VM Pango packages
- [ ] #12 Cosmetic: the range picker label alignment is fixed and the PDF download link also appears on the child page, or both are consciously dropped in a note
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Originating tasks: TASK-17 review Lows 1 to 5 and builder notes; TASK-18 review Lows 1 to 3 and Notes for TASK-20/21/22.
<!-- SECTION:NOTES:END -->
