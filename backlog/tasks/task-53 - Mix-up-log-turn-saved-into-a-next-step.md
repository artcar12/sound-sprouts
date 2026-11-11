---
id: TASK-53
title: 'Mix-up log: turn ''saved'' into a next step'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:42'
updated_date: '2026-11-11 19:26'
labels:
  - frontend
  - ux
dependencies: []
priority: high
ordinal: 61000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 3). After Save the form clears with a small 'Saved' line and the patterns panel is below the fold, so parents don't know what to do next or whether anything changed.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 After saving, a message shows how many mix-ups are logged, says this does not change practice yet, and offers Look for patterns (scrolls to and focuses it) and Log another
- [x] #2 Recent entries appear above the patterns panel so the new entry is visible
- [x] #3 A short hint suggests logging a few over several days before looking for patterns
- [x] #4 Wording via the text dictionary in both term sets; vitest covers the post-save message and actions
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. ConfusionPage: render the Recent entries panel above the analysis panel (AC2); the child page's #patterns link keeps working (anchor unchanged).
2. QuickAdd gets the reloaded entry list. After Save, a status block replaces the one-line 'Saved': the saved pair, how many are logged (term sets: mix-ups / entries; shown once the reloaded list contains the new entry; 'or more' when the list hits the 100 default limit), that practice does not change yet, and two buttons: Look for patterns (scrolls the #patterns panel into view and focuses it) and Log another (hides the message, focuses What they meant). Focus goes to Log another after Save instead of the meant field, so the phone keyboard does not cover the message. Under 5 logged, Log another is the primary button; from 5, Look for patterns is.
3. A static hint under the intro: log a few over several days before looking for patterns (AC3).
4. ConfusionAnalysis.tsx: only tabIndex={-1} on the section so it can take focus (allowed focus target).
5. New keys only: confusion.ts (common), plain.ts + clinical.ts (term-bearing count, practice line, hint).
6. vitest: post-save message, count, both actions, order of sections, clinical wording; update the existing save test's focus assertion.
7. SPEC 12 'Where' bullet + changelog entry; make test.

8. Fix round 1: AnalysisPanel takes a ready prop so the #patterns deep link scrolls only after the Recent list above it has loaded; the next-step button gets its own key, Go to patterns.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented: Recent entries above the patterns panel; static few-over-several-days hint under the intro; after Save a status message (saved pair, count from the reloaded list once it contains the new entry, '100 or more' at the GET default limit, practice-not-changed line) with Log another (primary under 5 logged) and Go to patterns (primary from 5; scrollIntoView smooth + focus on the #patterns section). Focus moves to Log another after Save instead of the meant field (behavior change; existing test updated). ConfusionAnalysis.tsx: tabIndex={-1} on the section, plus the ready prop below. Text: new keys only (confusion.ts logAnother, goToPatterns; plain.ts/clinical.ts savedCount, savedCountMany, notYet, fewHint). SPEC 12 + changelog 1.62 (may collide with sibling version bumps at merge). Vitest: new tests in confusion.test.tsx.

Fix round 1 (review): the #patterns deep link scrolled on mount while the Recent list above the panel was still loading, so the panel moved down afterwards. AnalysisPanel gets an optional ready prop (default true); ConfusionPage passes !entries.loading and the hash scroll runs once when it turns true. New test: with a slow list GET, no scroll before it resolves, one scroll to the panel after. The next-step button has its own key, Go to patterns, instead of reusing the panel's Look for patterns.

Merged local main (TASK-66 shared recorder replaced HoldToRecord in ConfusionPage; AnalysisPanel's logged is now number | undefined): reapplied TASK-53 on main's ConfusionPage, kept both sides of the text-file key blocks, SPEC changelog entry renumbered to 1.72 after main's 1.71 with the Version line at 1.72. Validation after merge: tsc clean; vitest --maxWorkers=1 --testTimeout=60000 on confusion.test.tsx, confusion-analysis.test.tsx, children.test.tsx and src/text: 4 files, 64 tests passed, no Errors line.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
After saving a mix-up, the confusion log page now gives a next step instead of a one-line Saved: the saved pair, how many are logged (counted from the reloaded list, '100 or more' at the list limit), that practice doesn't change yet, and two buttons: Log another (primary under 5 logged; refocuses the first field) and Go to patterns (primary from 5; scrolls to and focuses the analysis panel). Focus moves to Log another after Save so a phone keyboard doesn't cover the message. Recent entries now sit above the analysis panel, the #patterns deep link scrolls only after that list loads, and a hint under the intro says to log a few over several days first. Wording is in both term sets (new keys only); SPEC 12 and changelog 1.72 updated. Verified with vitest in confusion.test.tsx (post-save message and count wording 1/2/5/100+, both actions with focus and scroll, primary-button switch, clinical wording, section order, deep-link scroll after list load) plus tsc; reviewed and re-reviewed by a separate session.
<!-- SECTION:FINAL_SUMMARY:END -->
