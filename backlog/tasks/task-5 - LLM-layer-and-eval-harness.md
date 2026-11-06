---
id: TASK-5
title: LLM layer and eval harness
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:29'
updated_date: '2026-11-06 00:36'
labels: []
milestone: m-0
dependencies:
  - TASK-4
references:
  - docs/SPEC.md
ordinal: 5000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Lets a parent paste SLP goal text and get a draft goal mapped onto reference IDs, and lets the model be chosen on evidence. Implements SPEC.md section 8 (paste SLP goals source, proposal flow, rules) and section 16 (LiteLLM + instructor, config, eval, privacy redaction, supply chain, failure handling).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 LLM client uses LiteLLM + instructor with LLM_MODEL, LLM_API_KEY, LLM_API_BASE and per-task overrides from .env; the model is configurable without code changes
- [x] #2 Output schemas are built at runtime from loaded reference IDs (Literal[*phoneme_ids] etc.); invalid replies are retried with validation errors at most twice; unmappable items are returned as not mapped rather than dropped
- [x] #3 Redactor strips the child's name and nicknames, DOB and date-like strings, and the household redaction list; the parent sees and can edit the redacted text before anything is sent; the LLM receives age in months, never name or DOB; prompts and responses are logged with redacted text only
- [x] #4 Paste-SLP-goals proposal endpoint returns a draft goal with targets, word lists from the bank, pair sets, age-norm flags and unmapped items, and returns a clear error when the LLM is unavailable while pick-from-lists keeps working
- [x] #5 make llm-eval MODEL=... runs a fixture set of sample SLP goal texts and confusion entries and reports precision and recall per model
- [x] #6 LLM output validation tests use recorded fixtures with no live calls in CI (section 20)
- [x] #7 Regenerate makes a new draft goal from new or edited input and archives the old draft (SPEC.md section 8)
- [x] #8 API lets the parent view and edit the per-household redaction list (SLP name, clinic, school, siblings) that the redactor uses
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Deps: litellm and instructor pinned exactly (releases at least two weeks old) via uv add; litellm imported lazily with the local model cost map (no network at import).
2. Config: field_validator(mode=before) turning empty strings into None for the optional LLM settings; test.
3. app/llm: errors (not configured / unavailable / invalid reply), LLMClient over instructor.from_litellm (Mode.JSON) with an injectable completion callable, per-task model (goals, analysis), max_retries=2, logging of redacted prompts and replies; ReplayCompletion for recorded fixtures.
4. app/llm/schemas.py: GoalProposal and ConfusionLabels models built at runtime from loaded reference ids (Literal of consonant ids, process ids, approach ids, positions, levels), with the GoalPick field rules as validators so invalid replies are retried; unmapped entries keep the original text.
5. app/llm/redact.py: deterministic redactor (child name, nicknames, DOB and date-like strings, emails, phone numbers, household terms), idempotent on its own placeholders.
6. Data: Child.nicknames and a redaction_term table (household, kind, text); Alembic migration; SPEC 6 ER update.
7. API: GET/PUT /households/{id}/redaction-terms; nicknames on child create/patch/out; POST /children/{id}/goals/redact (preview, no LLM) and POST /children/{id}/goals/from-slp-text (parent-approved text, re-redacted, LLM, engine draft, save_draft, replaces_goal_id archives the old draft); 503 when not configured or unavailable, 502 on invalid reply after retries.
8. Eval harness: scripts/llm_eval.py + make llm-eval MODEL=... (live) or REPLAY=dir (recorded); cases under evals/cases (goals, confusion), recordings under evals/recordings/<name>; precision and recall per model; pytest runs it in replay mode.
9. Tests first for each slice (schemas, retry, unmapped, redactor, config, endpoints with a fake client, isolation/CSRF sweeps), then make test, make types, SPEC changelog 1.11, finalize task.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
New routes (all under /api, login + household membership; POST/PUT need X-Requested-With):
- POST /children/{id}/goals/redact {text} -> {text, replacements[{label,count}], age_months, llm_configured}. Step 1: nothing sent, stored or logged.
- POST /children/{id}/goals/from-slp-text {text, replaces_goal_id?} -> 201 GoalOut (from-lists shape; unmapped now [{text, reason}], plus suggested_approach). Step 2: text re-redacted, LLM goals task, engine draft, save_draft(source=slp_text, input_text=redacted). 503 not configured / provider failure, 502 invalid after 2 retries.
- GET|PUT /households/{id}/redaction-terms: the redaction list, replaced as a whole ({terms:[{kind,text}]}, kinds slp/clinic/school/sibling/other, 2-100 chars, case-insensitive duplicates dropped, max 200).
- Child create/patch/out gain nicknames (2-50 chars, max 20); editing them doesn't make settings custom.

Decisions the spec did not settle (SPEC 1.11 records the schema-level ones):
- Two-step paste flow: preview then propose; the proposal re-runs the redactor on the parent-approved text (idempotent on its own placeholders), so a name typed back in is still stripped. input_text stores the text that was sent.
- Redactor: placeholders [CHILD] [DATE] [EMAIL] [PHONE] [SLP] [CLINIC] [SCHOOL] [SIBLING] [REDACTED]; whole-word, case-insensitive, flexible whitespace, longest term first; the child's full name and each part of it and of each nickname; terms under 2 chars ignored. Dates: numeric d/m/y with one separator, ISO, mm/yyyy, month-name forms (capitalised month, so 'may say' stays). Kept on purpose: fractions like 4/5 trials, percentages, bare years, ages like 4;4. Emails and phone numbers added (cheap, identifying). The preview returns counts per placeholder, never the removed words.
- Data: Child.nicknames JSON (server_default []) and table redaction_term (id, household_id FK cascade, kind, text); migration ef2f69dfdd87.
- LLM client: instructor.from_litellm(Mode.JSON), max_retries=2 (three calls at most, verified with a replay), provider errors (openai.OpenAIError family that LiteLLM raises, ConnectionError, TimeoutError) are LLMUnavailable and not retried; messages name only the exception class. Client is app.state.llm (LLMDep); completion function injectable. litellm imported lazily with LITELLM_LOCAL_MODEL_COST_MAP=True and telemetry off. Logger app.llm logs the redacted request messages and reply text at INFO, never the key.
- Schemas: GoalProposal with Literal ids built per loaded Reference (consonants only for phoneme_id, processes, approaches); the GoalPick kind rules as a validator so bad combinations are retried; targets and unmapped required even when empty. ConfusionLabels (entry index, substitutions over all phoneme ids, process ids, unmapped note) for the analysis task, built now for the eval; TASK-10 adds counting, ranking and routes.
- Mapping: a proposed kind the child's approach doesn't take becomes an unmapped item with the reason and the approaches that take it (keeps the TASK-4 rule that drafts only hold kinds the approach takes); unsupported level -> nearest_supported_level; duplicate (kind, ids, position, in_cluster) dropped; words from the engine, with the LLM's suggested words that are in the engine's list first; suggested approach shown, never applied. A reply with no targets still saves a draft (unmapped only); approve refuses it as before.
- Regenerate: replaces_goal_id on from-slp-text like from-lists (any source can be replaced; must be the child's draft, 404/409 otherwise); the old draft is archived in the same commit as the new one, so a failed LLM call changes nothing.
- Eval: app/llm/evaluate.py + scripts/llm_eval.py; make llm-eval MODEL="a b" [RECORD=1] live (refuses without LLM_API_KEY), make llm-eval REPLAY=evals/recordings/<name> replay. Cases in evals/cases/{goals,confusion}.yaml (7 goal texts covering sound, sound_position, pattern and unmappable wording; 2 confusion sets of 7 entries), validated against the reference ids. evals/recordings/handwritten holds hand-written replies (README says so: not from any model) with one retry, one miss and one extra so the report shows real numbers. Micro precision/recall, unmapped found/expected, errors count as misses.
- No live calls: tests/conftest.py autouse fixture makes app.llm.client.litellm_completion raise, so any accidental live path fails the suite. No live call was made while building this.
- Deps: litellm==1.106.2 (2026-10-21; newer 1.106.x-1.108 were under two weeks old), instructor==1.17.0; pytest ignores LiteLLM's ReadOnly TypedDict UserWarning.

Belongs to other tickets: the review UI, redaction preview editor and redaction-list screen (TASK-6); confusion analysis counting, ranking and routes (TASK-10); accepting LLM-suggested words that aren't in the bank as household words with CMUdict (TASK-15); choosing LLM_MODEL from a live eval (TASK-28, needs the owner's key and the Go plan terms).

Validation: make test green (ruff, 686 pytest in 198 s incl. 94 new: tests/llm/test_redact.py, test_llm_layer.py, test_eval.py, tests/api/test_slp_goals.py; tsc; vitest 2/2). make types regenerated schema.d.ts, tsc clean. Migration: alembic upgrade head from empty + alembic check 'No new upgrade operations detected' + downgrade to 347f5e1ea0c4 on a scratch DB; tests/api/test_migrations.py compare_metadata passes. make llm-eval REPLAY=evals/recordings/handwritten prints goals P 1.00 R 0.89, confusion P 0.93 R 1.00. Isolation and CSRF sweeps (from the OpenAPI schema) cover the four new routes. No live LLM call made.

Review round 1 (11 findings, SPEC 1.12):
1. No network at LiteLLM import: app/llm/__init__.py sets LITELLM_LOCAL_MODEL_COST_MAP at module level before anything can import litellm; tests/llm/test_no_network.py imports app.llm, litellm and runs a ReplayCompletion in a subprocess with sockets blocked and asserts 0 connection attempts (the same probe without app.llm sees 3).
2. Redactor dates: d-Mon-y and Mon-d-y with - / . or space and any case of month next to digits, y/m/d and y.m.d, compact YYYYMMDD/MMDDYYYY/DDMMYYYY, month-year any case; the child's DOB in every common rendering (padded or not, 2/4-digit year, US and day-first, compact, y-m-d) as a backstop; unseparated 10-digit (and +1) phone numbers. Parametrized tests per form.
3. Names: split on spaces, hyphens and apostrophes; parts joined by space, hyphen, apostrophe or nothing; matching on an accent-folded copy (NFKD minus combining marks, apostrophe and dash variants unified) mapped back to original spans, trailing lone accents included. Tests: Mary-Kate variants, Zoë/Zoe both ways and decomposed, Renée, O'Malley/O’Malley/OMalley, Jo Ann/JoAnn, accented clinic name.
4. LLM_TIMEOUT setting (default 60 s, >0) sent as timeout= on every call; test checks the kwarg; litellm.Timeout -> 503 test already existed.
5. configure_logging() in create_app: app.llm at INFO with one stderr StreamHandler (idempotent, still propagates so caplog works); test that a record reaches it.
6. GOAL.proposal.notes (and GoalOut.notes): one note per merged duplicate (key ignores level; the note names both levels and the source text) and per moved level. Tests for both.
7. Eval: target keys carry +cluster/+singleton; cases may give expected levels (levels right column); unmapped extra column; check_cases validates suffixes and level keys. g03 now expects sound:s+cluster. Test with a cluster miss, a wrong level and a dumped mappable goal.
8. [tool.uv] exclude-newer = 2026-10-22T00:00:00Z (coordinator decision: covers transitive deps). Direct pins that were newer moved to the newest release before the cutoff: alembic 1.20.1->1.20.0, fastapi 0.162.0->0.159.1, pydantic-settings 2.16.2->2.16.1, python-multipart 0.0.33->0.0.32, pytest 9.2.0->9.1.1, ruff 0.17.4->0.17.1; litellm 1.106.2 and instructor 1.17.0 unchanged. Transitive moves include boto3/botocore 1.43.125->1.43.117, hf-xet 1.8.0->1.7.0, starlette 1.10.0->1.9.0, sqlalchemy 2.1.8->2.1.6, pydantic 2.14.3->2.14.1. The web/ npm lockfile is not covered by this setting.
9. Term labels come from one named group per term, never from re-normalizing the match; İngrid folds to Ingrid (test).
10. Test: replaces_goal_id naming another household's draft is 404 and neither draft changes.
11. save_draft refreshes the replaced goal and re-checks status == draft before archiving (409 otherwise); test approves the old draft from another session during the LLM call.

Validation round 1: make test green (ruff, 729 pytest in 226 s, tsc, vitest 2/2); make types adds GoalOut.notes only (the FastAPI downgrade left the OpenAPI output otherwise unchanged); make types-check clean after commit; replay eval: goals P 1.00 R 0.89, levels 7/7, unmapped 6/6 extra 0; confusion P 0.93 R 1.00. No live LLM call.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
LLM layer for paste-SLP-goals: LiteLLM + instructor client configured from .env with per-task models, reference-id schemas with two validation retries and unmapped items kept, a deterministic redactor (name, nicknames, dates, emails, phones, household redaction list), a two-step preview-then-propose flow with re-redaction, regenerate archiving the old draft, redaction-list API, 503/502 errors while from-lists keeps working, and an eval harness (live or replay) with precision/recall per model. Verified with make test (686 passed), make types, alembic upgrade/check, and the replay eval; no live calls.
<!-- SECTION:FINAL_SUMMARY:END -->
