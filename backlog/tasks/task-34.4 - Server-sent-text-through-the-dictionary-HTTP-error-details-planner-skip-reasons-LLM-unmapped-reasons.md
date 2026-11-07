---
id: TASK-34.4
title: >-
  Server-sent text through the dictionary (HTTP error details, planner skip
  reasons, LLM unmapped reasons)
status: Done
assignee:
  - '@claude'
created_date: '2026-11-07 01:33'
updated_date: '2026-11-07 18:14'
labels:
  - frontend
  - backend
  - ux
dependencies: []
parent_task_id: TASK-34
ordinal: 39000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Follow-up to TASK-34. TASK-34.1 moved every string the frontend writes into the text dictionary (web/src/text, SPEC 3.1), but by the owner's decision text the server sends was left out: about 50 HTTPException details, the planner's skip reasons and the LLM's unmapped reasons are still English written in app/ and shown as sent. So they can't follow the plain/clinical terms toggle (TASK-34.2) or a later language swap, and they read in clinical terms even when the rest of the UI is plain. The client-side error fallbacks in web/src/api/hooks.ts use the dictionary's default set outside React for the same reason.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Server responses that a parent sees carry a stable code plus parameters (alongside the English detail for logs and old clients), and the frontend renders them from dictionary keys
- [x] #2 Planner skip reasons and LLM unmapped reasons are shown through the dictionary, in the active term set
- [x] #3 The missing-key test covers the new keys, and a test fails if the server sends a code the dictionary has no key for
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. app/messages.py: registry of server text codes (CODES), Said {code, params, text}, Problem(HTTPException) with a handler that answers {detail, code, params}; RequestValidationError gets code invalid_request. Every parent-facing HTTPException in app/ becomes a Problem (health.py stays plain, ops only); a pytest guard fails on a bare HTTPException elsewhere.
2. Planner skip reasons (why_not returns Said), SkippedEntry, unrunnable_level_reason, missing_model_reason, RecordingNeed, goal notes and unmapped items carry code + params next to the English text. LLM reply schema (UnmappedItem) unchanged so prompts stay clinical; the LLM's own reason becomes code llm_reason {reason}.
3. scripts/export_server_codes.py writes web/src/api/serverCodes.ts from CODES (make types); pytest fails if the committed file is stale.
4. Frontend: server.<code> keys in plain.ts and clinical.ts; web/src/api/serverText.ts renders a coded message with the active t, resolving id params (approach, process, sounds, level, kind, target...) through the reference and refName; hooks.ts keeps the error as data (ApiError carries code/params or a client key) and useLoad/useAction render it at render time with useText, no defaultText at module load. KidMode skip reasons, GoalReview notes and unmapped, RecordingWarning (clinical), session errors go through it.
5. Tests first: pytest (codes on responses, guard, generated file current, skip/unmapped/notes codes), vitest (every server code has a key in both sets, rendering follows the terms toggle on a mounted screen, nested TextProvider inherits).
6. SPEC 3.1 + API notes, 1.23 changelog; make types; make test; commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions (TASK-34.4):
- One code registry, app/messages.py CODES (50 codes), dictionary keys server.<code> in both term sets (plain and clinical), not separate server.error/server.skip families: the same code (needs_recording, level_not_in_approach, kind_not_in_approach) serves a 422, a skip reason and a recording need.
- Wire shape: HTTP errors answer {detail, code, params}; detail stays the English string (or the 409's {message, skipped} object, the attempts 422 list, FastAPI's validation list) so logs, tests and old clients are unchanged. Skips, unmapped items and recording needs gain code + params beside their English; goal notes change from list[str] to list[{text, code, params}], with stored string notes read as {text, code: null} (shown as written). The caller still writes the English; the registry only lists codes, so detail texts and existing assertions barely moved.
- Params are ids, never display names; serverText.ts names them per term set (refName for approaches/processes/phonemes, term.levelShort, new term.kindShort family, term.activity, parent.goalStatus, targetTitle for a target object). New common keys: common.listAnd, server.param.none/thisTarget/source.
- Problem(HTTPException) subclass plus a handler; RequestValidationError gets code invalid_request with the failing fields. health.py stays a bare HTTPException (ops only); a pytest guard fails on any other bare HTTPException in app/.
- Drift guards: make types writes web/src/api/serverCodes.ts (SERVER_CODES, ServerCode, isServerCode); pytest fails if it is stale, if a code lacks a key in both sets or a key outlives its code, or if a used code is unregistered (and every registered code is used). tsc rejects server.${ServerCode} with no key; text.test.tsx expands the server. family. types-check covers serverCodes.ts.
- api/hooks.ts no longer imports defaultText: ApiError carries ErrorText data (server code, client key from CLIENT_ERRORS, or raw text) and useLoad/useAction/useErrorText word it at render time, so an error already on screen follows a terms switch or a bundle swap (this also covers the 34.1 low finding about hooks.ts, and the open lows: a nested-TextProvider inheritance test and an already-mounted-screen switch test, in api/serverText.test.tsx).
- LLM: the reply schema (UnmappedItem: text, reason) and prompts are unchanged and clinical; the LLM's free-text reason becomes code llm_reason {reason}, rendered as written in both sets (it can't be translated). LLMUnavailable/LLMInvalidReply now carry cause/retries so the message can be coded.
- RecordingWarning: plain keeps the owner-reviewed dictionary sentence (34.3); clinical now words server.needs_recording instead of showing the server's message.
- targetSubject/targetTitle moved from parent/describe.tsx to reference.ts (re-exported from describe.tsx) so serverText.ts can use them without an import cycle through ui.tsx and session.tsx.
- Removed the unused error.invalid key (old FastAPI list fallback now reads 'invalid' as raw English for old servers only).
- New plain wording for server.* keys is a builder draft, not owner-reviewed (34.3's review covered the client strings).
Validation: make test green: ruff clean, 862 pytest, tsc clean, vitest 17 files / 145 tests. make types: schema.d.ts updated, serverCodes.ts generated.

Committed af7f911.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Server text a parent can see now goes through the dictionary. app/messages.py registers 50 codes; parent-facing HTTP errors answer {detail, code, params} (Problem + handlers, validation errors get invalid_request), and planner skips, goal unmapped items, recording needs and goal notes carry code + params beside their English. The frontend words server.<code> from plain.ts/clinical.ts in the active term set (web/src/api/serverText.ts, ids named per set), and API errors are kept as data and worded at render time, so hooks.ts no longer binds defaultText. make types generates web/src/api/serverCodes.ts; pytest and vitest fail on a stale codes file, a code without keys in both sets, an unregistered code or a bare HTTPException. SPEC 3.1/10/16/20 and changelog 1.23. Verified with make test (862 pytest, 145 vitest, ruff and tsc clean).
<!-- SECTION:FINAL_SUMMARY:END -->
