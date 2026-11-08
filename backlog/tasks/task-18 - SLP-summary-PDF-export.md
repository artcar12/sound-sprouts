---
id: TASK-18
title: SLP summary PDF export
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:30'
updated_date: '2026-11-08 21:31'
labels: []
milestone: m-2
dependencies:
  - TASK-17
references:
  - docs/SPEC.md
ordinal: 18000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
One-click SLP summary rendered from an HTML template with SVG charts via WeasyPrint (SPEC.md section 14).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The PDF covers the chosen date range: targets and levels, accuracy per target, error trends, intelligibility, confusion log highlights, mention_to_slp notes, and a line that home parent scoring is not a clinical assessment
- [x] #2 A one-click PDF covers a date range with charts (Stage 3 done when)
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Tests first: SVG chart unit tests (tests/reports/test_charts.py), API and assembly tests (tests/api/test_slp_summary.py: real PDF, content via captured HTML, privacy, empty range, part weeks, 404, 422), deploy config check, vitest for the download link.
2. app/reports/charts.py: pure SVG line chart and stacked bars, top-five fold.
3. app/reports/slp_summary.py: assemble from child_progress (weekly), confusion highlights recounted for the range from the newest analysis labels, mention_to_slp suggestions in range, redactor on free text; clinical labels; Jinja2 template app/reports/templates/slp_summary.html; WeasyPrint render.
4. app/api/reports.py: GET /api/children/{child_id}/slp-summary.pdf behind ChildDep; shared range_or_problem in app/api/progress.py.
5. Progress page Download link with the current range, term keys in both sets.
6. weasyprint==70.0 and jinja2==3.1.6 pinned (uv lock); brew install pango here; apt packages in deploy/install.sh; DEPLOY.md developer setup.
7. SPEC 14 + layout + 1.41 changelog; make types; make test; commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions:
- Route GET /api/children/{child_id}/slp-summary.pdf?start&end&tz, always weekly; range defaults and 422 codes shared with the progress route through app.api.progress.range_or_problem. File name slp-summary-<start>-to-<end>.pdf, Cache-Control private, no-store.
- Clinical labels always (reader is an SLP): process name, /ipa/ symbols, level names, English labels written in slp_summary.py. Household term set ignored (test checks the HTML is identical under both).
- Age shown as years and months (and months); no name or DOB. Footer line says the name is left off on purpose with a line to write it on. The not-a-clinical-assessment line is near the top, at the end and in every page footer (@page).
- Mid-week start or end: weeks the range cuts are labelled 'part week' (no silent Monday alignment, so the PDF matches the chosen range).
- Confusion highlights: entries logged in the range, recounted with app.api.confusion.counted from the newest analysis's stored labels for those entries only; top 5 processes and substitutions; inconsistent meant words recomputed for the range with the analysis threshold. Words the redactor changes are dropped.
- mention_to_slp: Suggestion rows created in range, any status (shown with it); text redacted, words the redactor changes dropped.
- Rater relations grouped case-insensitively, first-typed form; a relation the redactor changes prints as 'listener'. Probe item words and rater transcriptions never printed (not in ChildProgress).
- Error chart folds to the top five types plus 'Other types' and 'Not tagged' (SPEC 14 says five; the screen uses four, see report).
- WeasyPrint imported lazily in render_pdf so the app starts without Pango; the PDF route alone needs it.
- weasyprint==70.0, jinja2==3.1.6 pinned (jinja2 was already transitive at that version). apt packages per the WeasyPrint 70 docs for Ubuntu plus fonts-dejavu-core in deploy/install.sh and in the CI workflow (the real-PDF test runs in CI).

Validation: make test green on the first run (ruff clean; pytest 1220 passed; tsc clean; vitest 27 files, 454 passed). Real PDF rendered through WeasyPrint 70.0 with Homebrew pango 1.58.2 (no DYLD_FALLBACK_LIBRARY_PATH needed on this Intel Mac); pages inspected as images: header facts, disclaimer, targets table, accuracy chart and table, error stacked bars and tables, intelligibility chart and table, confusion highlights, notes, name line, footer on every page.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Added GET /api/children/{child_id}/slp-summary.pdf: a weekly, clinical-terms PDF for the child's SLP built from child_progress plus confusion highlights recounted for the range and mention_to_slp notes, drawn by a Jinja2 template with Python SVG charts (app/reports/charts.py) and WeasyPrint. Age not name, free text through the household redactor, name-free file name, the not-a-clinical-assessment line on every page. Download link on the progress page in both term sets. weasyprint==70.0 and jinja2==3.1.6 pinned; Pango apt packages in deploy/install.sh and CI; DEPLOY.md developer setup; SPEC 14 and 1.41. Verified by make test (pytest 1220, vitest 454) including a real-PDF API test, captured-HTML content and privacy tests, chart unit tests and a vitest for the link.
<!-- SECTION:FINAL_SUMMARY:END -->
