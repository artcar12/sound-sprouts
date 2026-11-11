---
id: TASK-58
title: Privacy wording that contradicts the form
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-11 16:43'
updated_date: '2026-11-11 18:33'
labels:
  - frontend
  - copy
  - privacy
dependencies: []
priority: medium
ordinal: 66000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: UX review synthesis 2026-11-11 (.agent-runs/REVIEW-ux-synthesis.md, item 8). The child name hint says the app stores nothing else that identifies the child, directly above Date of birth (text/parent/childForm.ts); household words say nobody else sees them, though SLP reports and listener checks can share them.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The name and date-of-birth hints are accurate together (first name only; date of birth used to pick age-appropriate practice)
- [ ] #2 The household words intro says accurately who can see them
- [ ] #3 Wording matches the privacy policy draft (web/src/text/policy.ts); text.test.tsx passes
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Verified from code who can see household words: other households never (household-scoped API); the AI gets a word the dictionary lacks for a transcription (app/api/household_words.py, skipped when a redactor matches); naming listening checks draw items from the bank incl. household words (app/engine/probes.py naming_items, app/api/rate.py shows item words to the rater); the SLP summary prints no target words (targets are phonemes; mention and confusion words come from the confusion log, redacted). Export includes household_word, but that is the household itself.
2. Rewrite parent.childForm.nameHint so it names first name and date of birth as the identifiers, with what the DOB is for (matches policy.privacyBody.stores).
3. Rewrite parent.householdWords.intro in plain.ts and clinical.ts to name the two ways words leave the household (AI transcription, listening checks), matching policy.privacyBody.leaves.
4. Values only, no reorder. Run make test.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Changed values only (no reorder/reformat):
- parent.childForm.nameHint (web/src/text/parent/childForm.ts)
  old: First name only. The app stores nothing else that identifies your child.
  new: First name only, please no surname. The first name and date of birth are the only things the app stores that identify your child; the date of birth is used to pick practice that suits their age.
- parent.householdWords.intro (plain.ts)
  old: ...Your words are used in practice like the app's own, and nobody else sees them.
  new: ...Your words are used in practice like the app's own. Other families never see them, but a word the dictionary doesn't know is sent to the AI to suggest its sounds (never your child's name or a name on your list), and a listening check can include your words, so the listener sees them.
- parent.householdWords.intro (clinical.ts)
  old: ...and are visible to this household only.
  new: ...and are visible to this household only, except that a word not in CMUdict is sent to the LLM for a transcription (never one the redactors match) and naming probes can include household words, which the rater then sees.
Evidence: app/api/household_words.py (LLM transcription, skipped when a redactor matches); app/engine/probes.py naming_items draws from build_bank (seed + household words); app/api/rate.py shows probe item words to the rater. The SLP summary (app/reports/slp_summary.py) prints no target words (targets are phonemes; mention/confusion words come from the confusion log and are redacted), so it is not named. Matches policy.privacyBody.stores and .leaves.
Tests: ruff and pytest (1460 passed) via make test; make test then stopped at tsc because the worktree had no web/node_modules; after npm ci, tsc passed and vitest passed 39 files / 602 tests with --pool=threads --maxWorkers=2 (the default forks pool hit worker-start timeouts under machine load avg ~350, no test failures).
<!-- SECTION:NOTES:END -->
