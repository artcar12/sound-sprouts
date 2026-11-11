---
id: TASK-58
title: Privacy wording that contradicts the form
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:43'
updated_date: '2026-11-11 19:24'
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
- [x] #1 The name and date-of-birth hints are accurate together (first name only; date of birth used to pick age-appropriate practice)
- [x] #2 The household words intro says accurately who can see them
- [x] #3 Wording matches the privacy policy draft (web/src/text/policy.ts); text.test.tsx passes
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Verified from code who can see household words: other households never (household-scoped API); the AI gets a word the dictionary lacks for a transcription (app/api/household_words.py, skipped when a redactor matches). Listening checks do not use them: app/engine/probes.py _usable takes only source == "seed". The SLP summary prints no target words (targets are phonemes; mention and confusion words come from the confusion log, redacted). Export includes household_word, but that goes to the household itself.
2. Rewrite parent.childForm.nameHint so it names first name and date of birth as the identifiers, with what the DOB is for (matches policy.privacyBody.stores).
3. Rewrite parent.householdWords.intro in plain.ts and clinical.ts to name the one way words leave the household (AI transcription), matching policy.privacyBody.leaves.
4. Values only, no reorder. Run make test.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Changed values only (no reorder/reformat). Wording after review round 1:
- parent.childForm.nameHint (web/src/text/parent/childForm.ts)
  old: First name only. The app stores nothing else that identifies your child.
  new: First name only, no surname. The first name and date of birth are all the app stores that identifies your child; the date of birth is used to pick practice that suits their age.
- parent.householdWords.intro (plain.ts)
  old: Add words your child knows, like a pet's name or a favourite toy. ... Your words are used in practice like the app's own, and nobody else sees them.
  new: Add words your child knows, like a pet's name or a favorite toy. ... Your words are used in practice like the app's own. Other families never see them. A word the dictionary doesn't know is sent to the AI to suggest its sounds, but never your child's name or a name on your list.
- parent.householdWords.intro (clinical.ts)
  old: ...and are visible to this household only.
  new: ...and are visible to this household only, except that a word not in CMUdict is sent to the LLM for a transcription (never one the redactors match).
Evidence: app/api/household_words.py (LLM transcription route, skipped when any household redactor would change the word). Listening checks never include household words: app/engine/probes.py _usable takes only source == "seed" (round 1 wrongly said naming_items draws from seed + household words and claimed listeners see them; the reviewer caught it and that clause is removed from both term sets). The SLP summary (app/reports/slp_summary.py) prints no target words (targets are phonemes; mention/confusion words come from the confusion log and are redacted), so it is not named. Matches policy.privacyBody.stores and .leaves.
Round 1 tests: ruff and pytest (1460 passed) via make test; tsc passed after npm ci (worktree lacked web/node_modules); vitest 39 files / 602 tests passed with --pool=threads --maxWorkers=2 (forks pool hit worker-start timeouts under heavy machine load, no test failures).

Finalization: merged local main (clean, b427552); the three strings survived unchanged. tsc clean; vitest --maxWorkers=1 --testTimeout=60000 on text.test.tsx, household-words.test.tsx, children.test.tsx: 3 files, 41 tests passed, no Errors line.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Fixed privacy wording that contradicted the form and the data flow. The child name hint now names first name and date of birth as the only identifiers stored, and says the date of birth picks age-appropriate practice. The household words intro (plain and clinical) no longer says nobody else sees the words. It says other families never see them and that a word the dictionary lacks is sent to the AI for its sounds, never a redacted name. Checked against app code: household_words.py (LLM route behind redactors), probes.py _usable (seed words only, so listeners never see household words), slp_summary.py (no target words). Matches policy.ts stores/leaves sections. Verified: ruff + pytest 1460 passed (round 1), tsc clean, vitest full suite 602 passed (round 1) and text/household-words/children tests 41 passed after merging main. Reviewed and passed by the Backlog review session.
<!-- SECTION:FINAL_SUMMARY:END -->
