---
id: TASK-3
title: 'Engine: phonology, goals and activities'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:28'
updated_date: '2026-11-05 22:38'
labels: []
milestone: m-0
dependencies:
  - TASK-2
references:
  - docs/SPEC.md
ordinal: 3000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The deterministic core that turns reference data and a child's goals into practice. Implements SPEC.md section 5.5 (pair derivation), section 7 (interests drive word preference within a target), section 8 (pick-from-lists goal path and age-norm flag rules), section 9 (activity registry, RoundBuilder, RoundContext, levels; 9.1 minimal pairs, 9.2 say it), the cmudict ARPAbet mapping from section 5.4, and the picture provider protocol with the emoji implementation from section 17.

Listening (9.3) and the progression schedulers (section 11) are Stage 2. Stage 1 has a minimal session planner: it builds a plan from the approach's session template, the active targets and the child's attempt goal and time limit, and skips template activities that are not registered yet (listening in the minimal_pairs and cycles templates), so it makes no level decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 phonology.py detects phoneme positions (initial, medial, final) from syllabified transcriptions with a separate in_cluster flag, so /s/ in stop and /s/ in sun are distinct
- [x] #2 Pair derivation finds word pairs one edit apart (substitution, insertion or deletion) at a known position where the edit matches a process substitution, including deletion pairs (boat/bow, snow/so) and class expansion (velar to its member phonemes); pairs.yaml entries override or add; pairs whose words lack a resolved picture are reported as needs a picture instead of used
- [x] #3 cmudict.py maps ARPAbet to phoneme ids and syllabifies, so a new word gets a transcription the loader accepts
- [x] #4 PictureProvider protocol with an emoji implementation and a chain hook for parent uploads; words with no picture are excluded from word lists and pairs and are listable as unpicturable
- [x] #5 goals.py turns a pick-from-lists goal (process, sound, or sound + position) into draft targets with word lists from the word bank, with no LLM
- [x] #6 Age-norm flags (typical_for_age / beyond_typical) are computed from the child's current age in months against mastery_age_months and elimination_age_months, never stored, and recomputed on each call; each flag carries the review status of the norm it came from so unreviewed norms can be labeled
- [x] #7 Activity registry with @register_activity; say_it and minimal_pairs round builders declare their levels; say_it wraps phrase and sentence levels in carriers filtered for competing sounds and offers isolation and syllable only when a recorded model exists
- [x] #8 A startup check confirms every activity id in approaches.yaml is either registered or on an explicit Stage 1 not-yet-implemented list (listening only), and fails loudly otherwise
- [x] #9 RoundContext per SPEC.md section 9 carries the target, level, word list, pair sets, child settings and interests, and recent attempts; builders avoid repeating a recently used word and prefer words in the child's interest categories when there is a choice
- [x] #10 Stage 1 session planner builds a SessionPlan from the approach's session_template, the child's active targets, and the attempt goal and time limit from the child's settings; template activities not registered yet (listening) are skipped; it makes no level-change decisions (schedulers are TASK-12)
- [x] #11 Tests for pair derivation, position detection and age-norm flags (SPEC.md section 20) pass, plus planner tests covering listening being skipped in the minimal_pairs and cycles templates
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Write section 20 tests first: tests/engine/ for cmudict mapping + syllabification (and shipped transcriptions vs their ARPAbet comments), position detection (in_cluster, medial, final, vocalic r), pair derivation (swap, deletion, class expansion, in_cluster, pairs.yaml override/add, needs-a-picture), age-norm flags, goals from lists, say_it carriers and recorded-model levels, minimal_pairs rounds, recency/interest selection, planner (listening skipped), AC8 startup check.
2. app/engine/cmudict.py: ARPAbet->phoneme id map (AH0->ax, ER0->axr), max-onset syllabifier with English legal onsets, lookup hook protocol.
3. app/pictures/: PictureProvider protocol, EmojiPictureProvider, PictureChain with an upload slot first.
4. app/engine/phonology.py: occurrences with position + in_cluster (vocalic r counts as r), process substitution matching with class expansion, pair derivation with pairs.yaml merge and needs-picture split. app/engine/wordbank.py: seed + household words with pictures and derived pairs.
5. app/engine/inputs.py: engine input models for TASK-4 (ChildProfile, ChildSettings, TargetSpec, RecentAttempt, RecordedModel).
6. app/engine/goals.py: age-norm flags, pick-from-lists goal -> draft targets with word lists and pair sets.
7. app/engine/activities/: registry (@register_activity, RoundBuilder, RoundContext, NOT_YET_IMPLEMENTED={listening}, check), say_it.py, minimal_pairs.py, word selection (recency then interests).
8. app/engine/planner.py: Stage 1 plan_session from session_template; skip unregistered activities; build rounds.
9. Replace the loader's fixed KNOWN_ACTIVITIES with the AC8 registry check run in create_app.
10. make test green, update task notes and ACs, commit with task file, mark Done.

11. As built: added app/engine/inputs.py (engine input models), app/engine/wordbank.py (seed + household words with pictures and derived pairs) and app/engine/selection.py (recency then interests). AC8 moved from the loader's fixed KNOWN_ACTIVITIES list to the registry check in create_app. SPEC 1.7 records the decisions below.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions (SPEC 1.7 records the data-model ones):
- Positions come from the word's vowels: consonants before the first vowel are initial, after the last vowel final, else medial. in_cluster = another consonant next to it in the same syllable (onset or coda); consonants meeting across a syllable boundary (mon.key) are not a cluster.
- Vocalic r (er, axr) counts as /r/; its position is from the whole word: initial if it starts the word (earth), final if it ends it (tiger, her), medial otherwise (bird, turtle); never in a cluster; Occurrence.vocalic marks it. Pair derivation uses literal phonemes, so vocalic r takes part in no derived pair.
- Pair derivation: one substitution, or one deletion (the insertion direction is the same pair seen from the shorter word). word_a = the word with the target sound, word_b = the error word. One word pair can belong to several processes (key/tea fronting, tea/key backing). Derived ids are derived:<process>:<a>:<b>. pairs.yaml entries override a derived pair with the same two words (either order) and process, otherwise add. Indexed by one-slot wildcards, ~0.03s for 251 words, so no caching needed yet.
- Content fix: initial and final consonant deletion substitutions now have in_cluster: false. Without it, deleting one consonant of a cluster (bread/bed, brain/rain, tree/tea, fork/four, ghost/goat) was attributed to ICD/FCD; those are cluster reduction. Consequence: cluster deletions of sounds cluster_reduction doesn't list (b in brain, k in clock, k in fork) now derive no pair; widening cluster_reduction is an SLP question.
- Consonant harmony and weak syllable deletion derive no pairs (no substitutions). For word lists, goals.py uses structure: WSD = 2+ syllables with a schwa (ax/axr) syllable; harmony = 2+ stops/nasals at different places (dog, top, cup).
- Target.in_cluster is nullable (None = either), which a whole-sound target needs; TASK-4 should make the column nullable.
- TARGET_WORD.role: target or contrast (the pair's word_b, with pair_set_id). Target.status: active, mastered, archived.
- Age-norm flags: beyond_typical at or past the norm age, typical_for_age before, none for a null age or a vowel; each flag carries the norm's review status and note. Age in whole months from DOB (age_in_months).
- Goal picks: pattern (process_id), sound (phoneme_id), sound_position (phoneme_id + position, optional in_cluster); vowels are refused. Word lists exclude unpicturable words and words above the child's age (min_age_months), sorted interests first then alphabetically; not capped (the UI can paginate).
- Interests match word categories (file stems such as animals, vehicles), case-insensitive.
- Selection: words not in recent attempts first, among recent ones the longest ago first, then interest words, then a seeded shuffle; a round longer than the list cycles.
- say_it carriers: competing sounds are the target sounds plus what process substitutions turn them into (k competes with t and g; r with w and vocalic r). If every carrier of a level competes, the ones with the fewest competing sounds are used rather than dropping the level.
- Isolation/syllable models: RecordedModel with level and phoneme_id, keyed in WORD_RECORDING as model:<level>:<phoneme_id>:<label>. say_it offers those levels only when such a model exists for a target sound.
- minimal_pairs runs at word level only; the intended word is word_a; the two pictures are shown in random order.
- Pictures: PictureProvider.resolve(picture_key, *, word_id=None) so an upload provider can override a seed word's emoji per word. default_chain(uploads) puts uploads first, emoji second. Suggested upload key prefix: upload:<media_key>.
- Planner: attempt goal and time limit are the top of the child's ranges; the goal is split evenly over (activity, target) entries; unregistered template activities (listening) are skipped and reported; targets of a kind the approach doesn't take, or at a level an activity can't run, are skipped with a reason and their level left alone.
- AC8: the loader no longer holds a fixed activity list; check_activity_ids(ref) in app.engine.activities runs in create_app and raises ActivityRegistryError naming the approach and id. NOT_YET_IMPLEMENTED = {listening}.
- Verification: all 251 seed transcriptions equal their mapped ARPAbet comments, syllable boundaries included (maximal onset with English legal onsets); no transcription content bugs found.

Review round 1 fixes:
1. Selection: recency is now a window (RECENT_WINDOW = 10 attempts across the child's targets, app/engine/selection.py). Words outside it count as fresh and are ordered interests first, then least recently used, then random; words inside it come after, longest ago first. Callers pass at least RECENT_WINDOW recent attempts, newest first. Also fixed: never-used words were inside the window when few attempts were passed.
2. A pairs.yaml override is also indexed under the derived id it replaces, so stored derived:... pair_set_ids keep resolving.
3. Planner reports entries that get 0 items (attempt goal used up) and 'no active targets'; an empty plan is valid and TASK-4 should refuse to start it and show the reasons.
4. Content: prevocalic_voicing substitutions are singletons only (in_cluster: false). No current pairs change.
5. competing_sounds only adds consonant outputs; vocalization's ax/ow no longer drop 'the' or 'no' carriers.
6. SPEC 1.8: section 17 resolve signature and upload:<media_key> keys; section 6 word_id may be model:<level>:<phoneme_id>:<label>, and the dangling-id check accepts hw: and model: ids.
Findings 7 to 9 go to the coordinator (TASK-4 brief, content/SLP). Verified with make test (427 pytest).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Built the Stage 1 engine: app/engine/{cmudict,phonology,wordbank,inputs,goals,selection,planner}.py, app/engine/activities/ (registry, say_it, minimal_pairs, Round union) and app/pictures/ (protocol, emoji, chain with an upload slot). AC8 check runs in create_app. Content: ICD/FCD substitutions now singletons only. SPEC 1.7 records the data-model decisions. Verified with make test (ruff, 421 pytest incl. 343 engine tests, tsc, vitest), make types-check clean, and the app starting on shipped content.

Review round 1: recency window for word selection, override ids stay resolvable, planner reports skipped and empty entries, prevocalic voicing singletons only, vowel outputs don't compete with carriers, SPEC 1.8.
<!-- SECTION:FINAL_SUMMARY:END -->
