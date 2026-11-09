---
id: TASK-42
title: 'Parent UI text and dictionary follow-ups (say-it, tips, plain wording)'
status: To Do
assignee: []
created_date: '2026-11-09 02:26'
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
- [ ] #1 Targets with no from sounds never produce a recording need that cannot be satisfied; the parent is told to use the word level and no record link is shown (pytest and vitest)
- [ ] #2 SayItBuilder.build errors carry no raw engine wording
- [ ] #3 The scoring-tips close line is true for any close_weight, or the line is derived from the configured weight
- [ ] #4 Client-written errors use the active text dictionary (bundle swap test), and SPEC 3.1 is updated
- [ ] #5 The text.test comments and file names are accurate, or the arrays are exhaustive
- [ ] #6 A nested TextProvider test and a mounted-screen terms swap test exist
- [ ] #7 RecordingWarning names the sound in the active terms in plain and clinical modes (test)
- [ ] #8 Owner decision on keeping the position in sound-specific heard lines is recorded
- [ ] #9 Plain-mode LLM reasons are plain (prompt and eval change, SPEC 16), or the decision to leave them is noted in SPEC 3.1
- [ ] #10 A pytest reads a stored goal with plain string notes through the API
- [ ] #11 The stale re-export and the ErrorText name clash are cleaned up
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Originating tasks: TASK-30 review Lows 1 and 2, TASK-32.2 review Low 1, TASK-34.1 review Lows 3 and 4, TASK-34.2 review Lows 1 to 3, TASK-34.3 review Low 4, TASK-34.4 review Lows 2 to 4. TASK-34.1 Lows 1 and 2 were closed in TASK-34.2; TASK-34.4 Low 1 (owner review of server.* plain strings) is an owner item and not tracked here.
<!-- SECTION:NOTES:END -->
