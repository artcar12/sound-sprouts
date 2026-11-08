---
id: TASK-10
title: Confusion log analysis and inconsistency flag
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:29'
updated_date: '2026-11-08 03:01'
labels: []
milestone: m-1
dependencies:
  - TASK-9
references:
  - docs/SPEC.md
ordinal: 10000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Turns confusion entries into ranked target suggestions (SPEC.md section 12 analysis steps 1 to 4, section 8 goal source 3). The LLM only labels substitutions and process ids; counting, ranking and the inconsistency check are deterministic.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 LLM labels each entry with substitutions and process ids restricted to reference ids; counting and ranking by entries explained are deterministic
- [x] #2 Repeated meant words with differing heard forms past the configured threshold create a mention_to_slp suggestion
- [x] #3 The three approaches all run end to end; the confusion log produces ranked target suggestions (Stage 2 done when)
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Config: content/analysis.yaml (inconsistency_min_heard_forms, default 3) loaded into Reference.analysis; optional CMUDICT_PATH setting.
2. Engine app/engine/confusion.py (pure): normalise, meant IPA lookup (word bank, then CMUdict), count per process and substitution, rank by entries explained, inconsistency check, suggestions per approach.
3. API app/api/confusion.py: POST/GET /children/{child_id}/confusion/analysis (redacted entries to label_confusions, store CONFUSION_ANALYSIS, LLM failures as Problems 503/502), POST /children/{child_id}/goals/from-confusion (goal source 3 via draft_from_proposal, replaces_goal_id).
4. Server codes in app/messages.py + server.* keys; make types.
5. Tests first: tests/engine/test_confusion_analysis.py, tests/api/test_confusion_analysis.py, isolation/CSRF sweeps via route table.
6. Eval: more confusion cases + handwritten replays; test_eval counts.
7. Web: AnalysisPanel on ConfusionPage, propose-goal path, GoalReview regenerate for confusion goals; text keys; vitest.
8. SPEC 1.30, make test, commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions: (1) Endpoints: POST/GET /api/children/{child_id}/confusion/analysis (run+store, newest or null) and POST /api/children/{child_id}/goals/from-confusion {process_ids, replaces_goal_id?} for goal source 3. (2) No CMUdict is shipped in the repo, so step 1 uses the word bank (seed + household words, CMUdict-transcribed) then an optional CMUDICT_PATH text file (new setting, read once); words neither knows are reported in unmapped_words as not_in_dictionary and not sent. TASK-15 (household words) needs the same dictionary. (3) Meant and heard go through the child's redactor; a changed entry is not sent and is reported as private. (4) Inconsistency threshold inconsistency_min_heard_forms (default 3, >=2) in new optional content/analysis.yaml, loaded into Reference.analysis; grouping by normalised meant word, distinct normalised heard forms; mention_to_slp is server code mention_to_slp with the SPEC 12 wording. (5) Counting: per process entries explained (repeat ids once), substitution instances, most common substitutions; rank by entries, then instances, then reference order. (6) Suggestions are not stored; recomputed on read for the child's current approach: pattern approaches get the process, sounds-only (traditional) gets the most-changed consonant, none gives pick null with code confusion_no_target. (7) Goal from analysis makes no second LLM call: draft at word level in ranking order through draft_from_proposal (merges and notes as for SLP text). (8) Own LLM error codes analysis_llm_* (same 503/502) because the existing llm_* wording talks about reading SLP goals; brief said reuse the existing codes, so this is a deliberate deviation. (9) LLM label indices outside the input or repeated are ignored; missing entries count as unexplained. (10) goals._replaced_draft renamed replaced_draft for reuse. AC #3 left unchecked: this ticket delivers ranked target suggestions from the confusion log; 'the three approaches all run end to end' belongs to the later Stage 2 tickets (Listening, schedulers, approach switching).

Validation: make test green (ruff clean, pytest 942 passed, tsc clean, vitest 22 files / 369 tests). New: tests/engine/test_confusion_analysis.py (20: normalising, transcription, counting/ranking, threshold below/at/above with normalisation, suggestions), tests/api/test_confusion_analysis.py (21: success, unmapped, CMUdict, private, threshold from config, invalid reply retried then ok, 3 invalid -> 502, provider failure -> 503 no retry, not configured, new/removed entries, newest wins, sound approach, goal from analysis incl. merge, regenerate, no target, errors), 2 config loader tests, isolation/login/CSRF sweeps cover the 3 new routes via the route table; eval case c03_inconsistent with a handwritten replay (retry path), make llm-eval REPLAY scores 3 confusion sets; web/src/parent/confusion-analysis.test.tsx (8). SPEC 1.30.

Fix round 1 (review findings): (1) Step 3 attribution: app.engine.confusion.attribute gives each labelled process only the entry's substitutions its reference rules match (process_rules: processes.yaml from phoneme or place/manner class expanded, to or deletion; positions and in_cluster not checked because labels carry no position). A labelled process matching nothing in the entry gets the leftover substitutions no labelled process matches (may be none: still counts the entry, 0 instances); a substitution two labelled processes match counts for both; the per-substitution ranking still counts every substitution. count_patterns now takes the rules. Counts are recomputed from stored labels on every read (stored_result in app.api.confusion), so analyses stored before the fix read attributed without a re-run; the stored processes/substitutions are left as written. Label schema and TASK-5 eval untouched. (2) SPEC 8: 'sources 2 and 4' with source 3's exception. (3) warn_unreadable_cmudict in app.api.deps logs a warning at startup (create_app) and on first use when CMUDICT_PATH is set but not a readable file; read errors are logged too. New SPEC 22 open item 'CMUdict' (where it comes from, how it reaches production); no dictionary downloaded. (4) Test: replaces_goal_id naming another child's or another household's draft answers 404 before the analysis check and archives nothing. Tests added: 2 engine (two-process entry, fallbacks), 4 API (two-process traditional suggestion, recount on read of an old-style row, cross-child/household replaces_goal_id, unreadable CMUDICT_PATH). SPEC 1.31. make test green: ruff clean, pytest 948, tsc clean, vitest 369; llm-eval replay unchanged.

AC #3 (three approaches run end to end) verified by TASK-14: tests/api/test_sessions.py::test_three_approaches_run_end_to_end_with_a_switch.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Confusion log analysis (SPEC 12 steps 1-4): run/read endpoints, word bank + optional CMUdict transcription with unmapped words reported, redacted entries to the existing analysis LLM task, deterministic counting/ranking and the inconsistency check (threshold in content/analysis.yaml) adding mention_to_slp, storage as CONFUSION_ANALYSIS, suggestions per current approach, goal source 3 drafts reviewed in GoalReview, and a panel on the confusion page in both term sets. Verified with pytest (engine, API with replay LLM, sweeps, eval replay) and vitest; make test green. AC #3 stays open for the other Stage 2 tickets.
<!-- SECTION:FINAL_SUMMARY:END -->
