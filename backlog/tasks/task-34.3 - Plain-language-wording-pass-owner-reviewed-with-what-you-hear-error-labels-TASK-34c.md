---
id: TASK-34.3
title: >-
  Plain-language wording pass, owner-reviewed, with what-you-hear error labels
  (TASK-34c)
status: Done
assignee:
  - '@claude'
created_date: '2026-11-07 01:16'
updated_date: '2026-11-07 17:44'
labels:
  - frontend
  - ux
dependencies:
  - TASK-34.1
  - TASK-34.2
parent_task_id: TASK-34
ordinal: 38000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Last step of TASK-34 (read its plan, section 4). Once the wording is in the dictionary (TASK-34a) and reference names have plain forms (TASK-34b), the plain set still mostly holds today's SLP-flavoured wording. The clearest example from the TASK-8 walkthrough: after Close or Not yet, the optional What did you hear? panel lists process names a parent can't match to what they heard. This ticket rewrites the plain wording for a parent using the app cold. Kid-mode text is not reworded. The rewrite is a draft for the owner: nothing is committed until they have reviewed it.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Plain-language labels for error types say what the parent would hear (for example says t for k, tat for cat), and clinical mode still shows the process name
- [x] #2 A review table (screen, key or YAML field, current text, proposed plain text, clinical text, plus a short style guide) is delivered in the shared session notes folder and the owner reviews it before any wording is committed
- [x] #3 Only owner-approved wording is applied, covering the plain dictionary set and the YAML plain fields; kid-mode text is unchanged
- [x] #4 Tests that assert parent-facing text are updated to the approved wording and make test passes
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Phase 1 (draft, nothing committed):
1. Read SPEC 1, 3.1, 5, 9, 10, 20; the plain set (web/src/text/plain.ts), every plain_name/plain_description in content/*.yaml, and parent-mode common strings (common.ts, text/parent/*.ts) with the screen each appears on.
2. Draft the plain rewrite against the style guide (what you would hear or do, no jargon, "your child", short sentences, sentence case, no em dashes, one name per thing across screens). Error types get a plain_heard sentence per process with a concrete example.
3. Include the flagged items: RecordingWarning (client dictionary sentence in plain mode instead of the server /ipa/ message), quoting single-letter sound names mid-sentence, scheduler config values shown as raw fractions, plain activity prefix on kid skip reasons. Kid-mode text unchanged.
4. Deliver the review table (docs/wording-review-TASK-34.3.md, untracked, and the notes folder copy) with Decision prefilled accept, plus a Code changes needed section.
Phase 2 (after owner review):
5. Apply accepted/edited rows only to plain.ts, YAML plain fields and processes.yaml plain_heard; code changes (plain_heard model/API/types, errorChoices, RecordingWarning switch, config value formatting).
6. Update tests asserting parent-facing text; make test and make types green; delete the review file; commit with the task file; notes folder report.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-11-07 owner review: all 165 rows of the review table accepted (0 edits, 0 rejects), so no rejected rows to list. Applied to plain.ts, common/parent text, processes.yaml and approaches.yaml.
Decisions:
- plain_heard is a required NonEmptyStr on Process (startup fails without it); export-reference shows it as "What you hear". LLM prompts never use it (guard test extended).
- Sound-specific heard lines only where a substitution's from is exactly the target's sound and to is a consonant or null (deletion; in_cluster true gives the blend wording). A vowel to (vocalization l to ow) or a class-based from (velar, stop) uses plain_heard. Positions on a substitution are not mentioned in the line.
- Rows E14 to E16 were reviewed as Says “{to}” for “{from}”; the dictionary values are Says {to} for {from} and the quotes come from soundInText, so “th” (as in thin) quotes only the letters and the on-screen text matches the reviewed rows for single letters.
- errorChoices/processNames take {t, refName, terms}; processNames also takes the target so a word pair's own process gets the same label as the panel list.
- RecordingWarning shows the server message only in clinical terms; the dictionary sentence lost its {level} placeholder.
- Fraction config keys (threshold, step_back_threshold, resolved_threshold, close_weight) show as rounded percentages in plain; others as numbers; clinical raw.
- The 11 keys that need a clinical form moved from common into both term sets keeping their key names (parent.goalReview.pairs, ...); text.test.tsx needed no rule change.
- Tests whose negative assertions matched the old "needs your recording" wording were tightened to the new phrase so they can still fail.
Validation: make test green (ruff, pytest, tsc, vitest 131), make types regenerated (schema.d.ts +plain_heard). Not checked in a running dev server.

make test: exit 0, ruff clean, 847 passed, tsc clean, vitest 131 passed.

Fix round 1 (reviewer findings): heardLabel filters the substitutions for exactly the target's sound into a consonant or null first (a vowel substitution listed earlier no longer hides a consonant one). All swaps give one line naming every distinct to sound with either() (Says “w” or “y” for “l” under gliding); all drops of one kind give the drop or blend-drop line; swaps mixed with drops, or drops of both kinds, use plain_heard. either() moved from parent/soundModels.tsx to text/index.tsx so kid code can use it without importing a parent screen module; it uses the existing common.listOr/listSep keys, so no new dictionary key (the heard keys live in common, plain-mode only). terms.test.tsx gains a case with two substitutions from one sound, a leading vowel substitution, three swaps with a duplicate, and a swap plus drop. SPEC 1.22: 3.1 wording, and section 5 now attaches the description fallback to plain_description.

Fix round 1 validation: make test green (ruff clean, 847 pytest, tsc clean, 132 vitest).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Applied the owner-reviewed plain-language wording (165 rows, all accepted) to the plain term set, parent screen text and content YAML plain fields. Processes gain a required plain_heard (what a parent would hear, with an example) that labels error types on the What did you hear? panel in everyday words, with sound-specific lines for sound targets; clinical terms keep process names. Plain mode quotes sound letters in sentences, shows scheduler fractions as percentages, uses the dictionary recording warning instead of the server's /ipa/ text, and drops the process from a word pair's heard option; 11 screen strings naming clinical ideas moved into the term sets. Kid-mode text unchanged. SPEC 1.21. Verified with make test (847 pytest, 131 vitest, tsc, ruff) and make types.

Fix round 1: heard lines for a sound target name every consonant the process swaps it for (Says “w” or “y” for “l” under gliding), a leading vowel substitution no longer hides a consonant one, and swaps mixed with drops use plain_heard; new terms.test case; SPEC 1.22 (3.1 wording, section 5 fallback sentence). Verified with make test (847 pytest, 132 vitest, tsc, ruff).
<!-- SECTION:FINAL_SUMMARY:END -->
