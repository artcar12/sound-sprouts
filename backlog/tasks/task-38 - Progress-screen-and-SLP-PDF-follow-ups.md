---
id: TASK-38
title: Progress screen and SLP PDF follow-ups
status: Done
assignee:
  - '@claude'
created_date: '2026-11-09 02:26'
updated_date: '2026-11-09 15:00'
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
- [x] #1 The progress screen error fold follows one shared rule with the PDF (five types, fold from the sixth), or SPEC 14 says four, and a test pins it with exactly five and six types
- [x] #2 Chart, tooltip and table use the same accuracy rounding
- [x] #3 --chart-other uses var(--field-line) (or SPEC 3.2 says it is a fixed grey), and the contrast test covers it in every style
- [x] #4 An API test uses a fixture approach whose scheduler sets another close_weight (accuracy and time_based) and checks close_weight and a point accuracy
- [x] #5 Regression tests cover a 23 h and a 25 h DST day for ProgressRange.utc_bounds and an attempt in the repeated hour
- [x] #6 The PDF route answers a Problem 503 pdf_unavailable (server code plus text keys in both term sets) when WeasyPrint or Pango fail to load, with a test that monkeypatches the import to fail
- [x] #7 The PDF confusion highlights drop entries whose meant or heard the redactor changes before counting forms, like the analysis
- [x] #8 Tests cover a labelled entry before the range being excluded and a private heard form not printed
- [x] #9 SlpSummary.notes is either used or removed
- [x] #10 Owner decision recorded in SPEC 14 on whether household words are filtered from the PDF confusion words
- [x] #11 SPEC 19 mentions the CI apt step and the VM Pango packages
- [x] #12 Cosmetic: the range picker label alignment is fixed and the PDF download link also appears on the child page, or both are consciously dropped in a note
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Tests first: vitest for the error fold at exactly five and six types and one-decimal accuracy in chart rows and table; pytest pinning fold_top at five and six types and the screen constant; styles.test covers --chart-other (now var(--field-line)) and the new --chart-untagged in every style; API test with a fixture reference whose accuracy and time_based configs set close_weight 0.25/0.75; DST tests (23 h and 25 h days, repeated hour) in test_trends and test_progress; pdf_unavailable 503 test with WeasyPrint import monkeypatched to raise ImportError and OSError; confusion highlight tests (entry before range excluded, private heard form dropped before counting).
2. Screen: TOP_ERROR_TYPES = 5 shared rule, folded bar in --chart-other, Nothing picked in --chart-untagged; one-decimal accuracy helper used by chart, tooltip and table; Show label aligned; Download PDF link on the child page.
3. PDF: render_pdf raises PdfUnavailable on ImportError/OSError, route answers Problem 503 pdf_unavailable; confusion entries with private meant or heard dropped before inconsistent_words; one-decimal percents; colors match the screen tokens; SlpSummary.notes removed.
4. SPEC 1.50: 3.2 tokens, 14 fold rule, rounding, household words decision, pdf_unavailable, child page link; 19 CI apt step and VM Pango packages; 20 new tests; changelog.
5. make types, make test, commit, finalize.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Originating tasks: TASK-17 review Lows 1 to 5 and builder notes; TASK-18 review Lows 1 to 3 and Notes for TASK-20/21/22.

Decisions: (1) One fold rule: five types drawn, fold from the sixth, screen TOP_ERROR_TYPES = 5 and PDF charts.FOLD_AFTER = 5; tests/reports/test_charts.py reads the screen constant and fails if they differ; vitest pins exactly five and six types (bar count, legend, legend fills); pytest pins fold_top at five and six. Five drawn types plus folded plus Nothing picked needs seven colors, so a new token --chart-untagged = var(--muted) colors Nothing picked and --chart-other = var(--field-line) colors the folded series. The PDF's OTHER_COLOR/UNTAGGED_COLOR now equal the soft style's field-line and muted (they were #8a8a80 and #c9ccc4, which matched no token); a pytest keeps PDF literals equal to the :root tokens. (2) One decimal everywhere: chart, tooltip and table on screen (accuracyPercent + toLocaleString max 1 fraction digit) and the PDF percent_text (62.5%, 75%); SPEC 14 had no rule that said otherwise. (3) styles.test.ts already resolves var() per style; added --chart-untagged to the 3:1 pairs and a per-style check that the greys equal --field-line and --muted and differ. (6) render_pdf wraps ImportError/OSError in PdfUnavailable; the route logs and raises Problem 503 pdf_unavailable with Cache-Control no-store; DEPLOY.md now says 503 instead of 500. The plain <a download> link still cannot show the text; noted in SPEC 14. (7) Entries with a private meant or heard are dropped whole before inconsistent_words, matching the analysis's private rule. (9) SlpSummary.notes removed (no spec-backed use). (10) Owner decision recorded in SPEC 14. (12) Show label: plain column label with .range-pick (align-self flex-start) instead of .row wrap; child page targets panel gets the Download link for DEFAULT_WEEKS (12) with a range line (new key parent.childPage.slpSummaryRange). Validation: make test green on the first run (ruff, pytest 1394, tsc, vitest 567); fold test mutation (TOP_ERROR_TYPES = 4) fails three vitests.

Fix round 1 (review Low 1): PDF accuracy used Python round(v, 1) (half to even) while the screen used Math.round (half up), so ties like 0.0625 printed 6.2% in the PDF and 6.3% on screen. Now both round half up from the accuracy's shortest decimal form: slp_summary.accuracy_text scales Decimal(repr(a)) by 100 and quantizes ROUND_HALF_UP; percent_text (PDF intelligibility percent) uses the same Decimal half-up rounding. accuracyPercent in ProgressPage.tsx applies toPrecision(12) before Math.round so a float artefact such as 201/400 (0.5025 * 1000 = 502.49999999999994) is 50.3 like the PDF, not 50.2. Ties 0.0625, 0.3125, 0.5625, 0.8125 and 201/400 tested in a pytest and the ProgressPage vitest. SPEC 14 states the half-up rule; 1.50 changelog note extended. Observation, not changed: probes.percent rounds the stored intelligibility percent half to even at the source; screen and PDF both print that stored value, so they agree.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Progress screen folds error types from the sixth like the PDF (one rule, pinned at five and six types on both sides, PDF literals kept equal to the soft tokens), new --chart-untagged token and --chart-other = var(--field-line), one-decimal accuracy on screen and in the PDF, 503 pdf_unavailable when WeasyPrint or Pango fail to load, PDF confusion highlights drop private entries before counting, SlpSummary.notes removed, close_weight and DST regression tests, SPEC 1.50 (3.2, 14 incl. household-words decision, 19 Pango packages, 20). Child page gets the SLP PDF link; Show label fixed. Verified with make test (ruff, pytest 1394, tsc, vitest 567).
<!-- SECTION:FINAL_SUMMARY:END -->
