---
id: TASK-42
title: 'Parent UI text and dictionary follow-ups (say-it, tips, plain wording)'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-09 02:26'
updated_date: '2026-11-10 00:35'
labels:
  - follow-up
dependencies: []
priority: low
ordinal: 50000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Low findings left after the TASK-30, 32.2, 34.1 to 34.4 reviews (all PASS). TASK-30:
1. app/engine/activities/say_it.py:62-76 (missing_model_reason) and :115-122 (runnable_levels), web/src/parent/soundModels.tsx:38-42 (pickNeed), SPEC 9.2: patterns with no from sounds (weak_syllable_deletion, consonant_harmony; reachable under the cycles approach at isolation and syllable) get recording_needs with sounds=[]: the message says to record the sound on its own and the link opens the recorder with no sound. Nothing can satisfy it. Treat isolation and syllable as levels say-it does not practise for such a target (message: choose the word level, no record link).
2. app/engine/activities/say_it.py:134-138: SayItBuilder.build still raises the raw ActivityError "say_it cannot run at level ...", unreachable only because plan_session filters with why_not first. Reword it so the no-raw-engine-error guarantee does not depend on ordering.
TASK-32.2:
3. web/src/text/common.ts kid.scoringTips.score.close says it counts as part of a right answer, which is false if close_weight is 0 (allowed by app/reference/scheduler_configs.py:12,25).
TASK-34.1/34.2:
4. web/src/api/hooks.ts:9 binds t from defaultText at module load, so client-written errors (error.invalid, signInAgain, serverProblem, requestFailed, somethingWrong, unreachable) are not reached by a whole-bundle swap. Thread t through errorMessage/toError and mention it in SPEC 3.1 Not in the dictionary yet.
5. web/src/text/text.test.tsx:29-30 says satisfies makes tsc fail when a new level or activity is added, but only FLAG_PARTS and RESULTS use it; LEVELS, POSITIONS, TARGET_KINDS, SOUND_LEVELS are plain arrays. Fix the comment or make them exhaustive. index.tsx:21 and common.ts:15 name text.test.ts, the file is .tsx.
6. web/src/text/index.tsx:136-142: inheritance of terms and bundle from an outer TextProvider has no test (nested providers: outer swaps bundle, inner passes only terms).
7. web/src/parent/terms.test.tsx:105: asserts new names after a client-side navigate, not on an already mounted screen. Render a term-bearing element on Settings or assert a mounted screen updates.
8. web/src/parent/soundModels.tsx:66 (RecordingWarning): shows the server recording_needs.message naming the sound as /ipa/ whatever the terms setting, next to a plain "Record s" link. Check whether TASK-34.4 closed it; if not use the dictionary sentence parent.soundModel.warning.
TASK-34.3/34.4:
9. Sound-specific heard lines drop the substitution position ("Says z for s" without "at the start"); owner may want it kept (SPEC 3.1, builder decision).
10. app/api/goals.py:112-116, web/src/text/plain.ts:146: LLM unmapped reasons render as the LLM wrote them in both term sets, so plain mode can read clinically. Needs a prompt and eval change (SPEC 16).
11. tests/api/: no pytest for StoredProposal._plain_notes (a stored goal with plain string notes read back as {text, code: null, params: {}} through GET /api/goals/{id}).
12. web/src/parent/describe.tsx:8 and GoalReview.tsx:12: stale re-export of targetSubject and targetTitle; import from ../reference. Also rename the local ErrorText type in kid/errorTypes.ts, which clashes by name with api/hooks.ts.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Targets with no from sounds never produce a recording need that cannot be satisfied; the parent is told to use the word level and no record link is shown (pytest and vitest)
- [x] #2 SayItBuilder.build errors carry no raw engine wording
- [x] #3 The scoring-tips close line is true for any close_weight, or the line is derived from the configured weight
- [x] #4 Client-written errors use the active text dictionary (bundle swap test), and SPEC 3.1 is updated
- [x] #5 The text.test comments and file names are accurate, or the arrays are exhaustive
- [x] #6 A nested TextProvider test and a mounted-screen terms swap test exist
- [x] #7 RecordingWarning names the sound in the active terms in plain and clinical modes (test)
- [x] #8 Owner decision on keeping the position in sound-specific heard lines is recorded
- [x] #9 Plain-mode LLM reasons are plain (prompt and eval change, SPEC 16), or the decision to leave them is noted in SPEC 3.1
- [x] #10 A pytest reads a stored goal with plain string notes through the API
- [x] #11 The stale re-export and the ErrorText name clash are cleaned up
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. #1: missing_model_reason returns a new code sound_level_no_sound (sounds=[]) when the target has no from sounds; RecordingNeed keeps it with sounds=[]; frontend RecordingWarning, level labels, pick hints and the child page say to use the word level with no record link. pytest + vitest.
2. #2: ActivityError carries the Said; SayItBuilder.build raises with why_not's reason (needs_recording / no_picturable_words), no engine wording. pytest.
3. #3: kid.scoringTips.score.close wording true for any close_weight.
4. #4: hooks.ts already keeps errors as data (TASK-34.4); add a vitest for a client-written error under a bundle swap on a mounted screen; SPEC 3.1 names client errors.
5. #5: verify text.test comments and file names (TASK-34.2/34.4 fixed them); adjust anything left.
6. #6: nested provider test exists in serverText.test.tsx; add a Settings-screen terms example line (term keys) and a test that it rewords on the mounted screen.
7. #7: RecordingWarning: extend the goal review test to assert the warning and link name the sound in each term set.
8. #8 decision: keep the position in plain heard lines when every substitution in the line is limited to the same positions. Vitest; SPEC 3.1.
9. #9 decision: leave LLM reasons as written; SPEC 3.1 note.
10. #10: pytest planting old string notes and unmapped on Goal.proposal, read through GET /api/goals/{id}.
11. #11: drop the describe.tsx re-export, import from ../reference; rename kid/errorTypes ErrorText to LabelText.
12. SPEC 3.1, 9.2, 16, 20 and 1.55; make types; make test; commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Originating tasks: TASK-30 review Lows 1 and 2, TASK-32.2 review Low 1, TASK-34.1 review Lows 3 and 4, TASK-34.2 review Lows 1 to 3, TASK-34.3 review Low 4, TASK-34.4 review Lows 2 to 4. TASK-34.1 Lows 1 and 2 were closed in TASK-34.2; TASK-34.4 Low 1 (owner review of server.* plain strings) is an owner item and not tracked here.

Decisions and findings:
- #1: new code sound_level_no_sound (target, level, sounds=[]) from missing_model_reason when model_sounds is empty; RecordingNeed keeps it with sounds=[]. Frontend: canRecord(need) false -> warning parent.soundModel.noSound (plain) or server.sound_level_no_sound (clinical, coded), no record link; level option '(choose words instead)'; pick hint ' · choose words instead'; child page 'Skipped in practice at this level.'
- #2: ActivityError takes a Said and keeps it as .said; SayItBuilder.build raises with why_not's reason, so the no-picturable-words ActivityError is gone too.
- #3: Close line now 'nearly right, but not quite.' (no claim about counting); test checks no counting claim.
- #4: TASK-34.4 already keeps client errors as data (no defaultText in hooks.ts); added a vitest swapping the bundle on a mounted screen for error.unreachable; SPEC 3.1 names CLIENT_ERRORS.
- #5: TASK-34.2/34.4 had fixed the file names and made the enum sets satisfies Records; comment now also names SOUND_LEVELS, CLIENT_ERRORS, SERVER_CODES and the LEVELS/TARGET_KINDS/POSITIONS comparison test.
- #6: nested provider test already in serverText.test.tsx (34.4). Settings now shows a term-bearing example line under the terms choice (parent.settings.termsExample); terms.test asserts it rewords on the same mounted element.
- #7: TASK-34.4 had closed it (plain uses the dictionary sentence, clinical server.needs_recording); the goal review test now also asserts the link text in both term sets (Record “s” on its own / Record /s/ on its own).
- #8 DECISION (owner delegated): keep the position when every substitution in the heard line is limited to the same positions (Says “z” for “s” at the start); mixed or anywhere -> no position. Reason: prevocalic voicing only acts at the start, so dropping it invites mislabelling a swap heard at the end. SPEC 3.1.
- #9 DECISION (owner delegated): leave LLM unmapped reasons as written in both term sets; no prompt or eval change, no live run needed. Recorded in SPEC 3.1 and 16.
- #10: tests/api/test_goals.py plants string notes and unmapped on Goal.proposal, reads GET /api/goals/{id}: code null, params {}.
- #11: describe.tsx re-export removed, GoalReview imports targetSubject/targetTitle from ../reference; kid/errorTypes ErrorText renamed LabelText.
Validation: make test green, ruff ok, pytest 1439 passed, tsc ok, vitest 584 passed (39 files). make types regenerated schema.d.ts and serverCodes.ts.

Fix round 1 (reviewer Low): the nested TextProvider test in web/src/api/serverText.test.tsx now gives the outer bundle a changed plain key (term.levelShort.isolation = OUTER PLAIN) as well as the clinical one, and the second render (outer terms=clinical bundle=..., inner terms=plain) asserts 'plain: OUTER PLAIN', so it pins that an inner provider passing only terms still inherits the outer bundle. Mutation check: with web/src/text/index.tsx changed to 'bundle ?? (terms ? defaultBundle : outer.bundle)' the test fails (cannot find 'plain: OUTER PLAIN'); with the source restored it passes. Test-only change, no SPEC or API change.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Targets with no sound to record (weak syllable deletion, consonant harmony) get sound_level_no_sound needs at isolation and syllable: told to use the word level, no record link, in both term sets. SayItBuilder.build raises with the coded why_not reason. Close scoring tip makes no claim about counting. Client errors tested under a bundle swap; Settings shows a term-bearing example tested on the mounted screen; RecordingWarning link text tested in both term sets. Decisions: heard lines keep a shared position limit; LLM reasons stay as written (SPEC 3.1, 16). Pytest for plain-string notes via GET /api/goals/{id}. Stale re-export and ErrorText clash cleaned up. SPEC 1.55. Verified with make test (1439 pytest, 584 vitest, ruff, tsc).
<!-- SECTION:FINAL_SUMMARY:END -->
