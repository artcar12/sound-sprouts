---
id: TASK-2
title: Reference data and seed content
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:28'
updated_date: '2026-11-05 20:09'
labels: []
milestone: m-0
dependencies:
  - TASK-1
references:
  - docs/SPEC.md
ordinal: 2000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The app is content-driven: what gets practiced comes from clinical reference YAML in content/, validated at startup. Implements SPEC.md section 5 (Review block, 5.1 phonemes and norms, 5.2 processes, 5.3 approaches, 5.4 word bank and carriers, 5.5 pairs.yaml, 5.6 age defaults) and the section 20 export-reference target.

Clinical honesty rules: every clinical entry (phonemes, processes, approaches) ships with review.status: unreviewed and cites its source; no invented norm or elimination ages. Only Phoneme.mastery_age_months is nullable: a phoneme mastery age that cannot be sourced is left null with a note. Process.elimination_age_months is required, so every process elimination age must be sourced; if one cannot be, report it to the coordinator instead of inventing a value. age_defaults is a product setting and carries no review block. The child's SLP reviews this data later (open item). Vowels go in phonemes.yaml so every word transcription resolves, but carry no norms. Word transcriptions come from CMUdict (BSD, US English) and are hand-checked.

Activity and scheduler ids: the activity registry is built in TASK-3 and listening plus the scheduler decision logic are Stage 2 (TASK-11, TASK-12). So this task checks approach activity ids and scheduler ids against fixed known-id lists (activities say_it, minimal_pairs, listening; schedulers accuracy, time_based) and defines the Config models for accuracy and time_based so scheduler config validates now. The registry-based check is TASK-3's.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Pydantic models for Review, Phoneme, Substitution, Process, Approach, Word, PairSet, carrier templates and age-default bands match SPEC.md section 5 (version 1.2); Phoneme, Process and Approach each carry source and a Review block; age-default bands carry no review block
- [x] #2 YAML loader validates every file in content/ and runs cross-file checks: every phoneme id in word transcriptions, substitutions, pairs and processes resolves; approach activity ids are in the fixed known-activity list (say_it, minimal_pairs, listening) and scheduler ids in the fixed known-scheduler list (accuracy, time_based); each approach's scheduler config validates against the Config model for accuracy or time_based defined in this task (decision logic stays in TASK-12). Any invalid file or broken reference fails startup loudly with a message naming the file and entry
- [x] #3 Reference cross-check tests (SPEC.md section 20) cover the shipped content and at least one broken-fixture case per check
- [x] #4 phonemes.yaml covers US English consonants with Shriberg Early/Middle/Late 8 groupings and Crowe & McLeod 2020 mastery ages, plus vowels with no norms; every entry cites its source and is review.status: unreviewed; a mastery age that cannot be sourced is null with a note, never invented
- [x] #5 processes.yaml covers the 13 processes in section 5.2 with parent-friendly descriptions, examples, substitutions (classes like velar allowed) and an elimination age sourced for every process (any process that cannot be sourced is reported to the coordinator, not invented); all review.status: unreviewed
- [x] #6 approaches.yaml contains traditional, minimal_pairs and cycles with the activities, session templates, target kinds and scheduler configs from section 5.3, each with a source and review.status: unreviewed
- [x] #7 carriers.yaml provides phrase and sentence templates; age_defaults.yaml matches section 5.6
- [x] #8 Word bank under content/words/*.yaml has 150 to 300 picturable early-vocabulary words grouped by category, each with syllabified IPA from CMUdict (hand-checked), an emoji picture_key and source: seed; pairs.yaml exists for hand-authored pairs
- [x] #9 make export-reference prints a table of norms, processes and approach defaults with sources and review status, suitable for the SLP to mark up
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Tests first: tests/reference/test_reference_checks.py copies an obviously fake fixture (tests/fixtures/reference/minimal) and breaks one thing per case (unknown phoneme in word / substitution / pair / carrier, unknown class, unknown word and process in a pair, unknown activity, template activity outside the approach, unknown scheduler, invalid scheduler config, missing review on phoneme/process/approach, missing source, missing elimination age, null mastery age without a note, vowel with a norm, bad review status, duplicate id, carrier without a blank, bad age bands, invalid YAML, missing file), asserting file + entry in the message; app factory refuses broken content. tests/reference/test_shipped_content.py checks the shipped content against the ACs.
2. app/reference/models.py (section 5 models, frozen, extra=forbid) and app/reference/scheduler_configs.py (AccuracyConfig, TimeBasedConfig, fixed known activity and scheduler lists).
3. app/reference/loader.py: load_reference(content_dir) -> immutable Reference; per-file validation then cross-file checks; one ReferenceDataError listing every problem as file: entry: message.
4. Wire into create_app (Settings.content_dir, app.state.reference, app/api/deps.py get_reference / ReferenceDep).
5. Seed content: phonemes (24 consonants + 17 vowels), processes (9 sourced; 4 unsourced in content/pending, not loaded, xfail tests), approaches, carriers, age_defaults, words (254 in 11 files), empty pairs.yaml.
6. scripts/export_reference.py + make export-reference.
7. make test green, SPEC 1.4 for Substitution.in_cluster, commit with task file.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions the spec did not settle:
- Loader runs in create_app (not a lifespan hook) so bad content stops uvicorn --factory before it serves, and every app instance (TestClient without a context manager, OpenAPI export) has app.state.reference. Routes get it via app/api/deps.py get_reference / ReferenceDep.
- Errors are collected across all files and raised once as ReferenceDataError, one line per problem: '<content/file>: id <x>: <message>' (or 'entry N' when there is no id).
- Models use tuples instead of lists (frozen Reference); Reference maps are MappingProxyType. extra=forbid everywhere.
- Place enum: bilabial, labiodental, dental, alveolar, postalveolar, palatal, labiovelar, velar, glottal. /w/ is labiovelar so the 'velar' class is exactly k, g, ng. /r/ is filed as alveolar. Class names = place and manner names only; a phoneme id may not equal a class name.
- Phoneme ids: p b t d k g f v th_voiceless th_voiced s z sh zh h ch jh m n ng l r w y; vowels follow ARPAbet: iy ih ey eh ae aa ao ow uh uw ah ax er axr ay aw oy. AH0 maps to ax (schwa) and ER0 to axr; stressed AH/ER to ah/er. TASK-3's cmudict mapping should use the same rule.
- mastery_age_months is the start of the Crowe & McLeod (2020) age band (e.g. 4;0-4;11 -> 48), with the band in each review note. Using the band end instead would flag later; SLP to confirm.
- Phoneme validation: consonants need place and manner; a null mastery age needs review.note; vowels must have no place, manner, Shriberg group or age.
- SPEC 1.4: Substitution gets optional in_cluster (true for cluster reduction deletions) so sun/un isn't derived as cluster reduction.
- Substitutions only take a class on 'from'; 'to' must be a phoneme id. Final consonant deletion uses manner classes (stop, fricative, affricate, nasal, liquid). Weak syllable deletion has substitutions: [] (syllable-level; TASK-3 detects it from syllable structure). Consonant harmony substitutions are context-dependent (TASK-3 should require the harmonizing sound elsewhere in the word).
- Unsourced processes (initial consonant deletion, backing, deaffrication, vocalization) are not in processes.yaml since the age is required and never invented; their text is in content/pending/processes_unsourced.yaml (not loaded), the content test for each is xfail(strict=True), and make export-reference lists them for the SLP. ICD and backing are usually called atypical, so an 'elimination age' may not exist at all; that may need a spec change rather than a number.
- Approach target_kinds (not in the spec): traditional [sound, sound_position], minimal_pairs [pattern, sound, sound_position], cycles [pattern]. Loader also checks session_template activities are in the approach's activities.
- Scheduler Config models carry the section 11 defaults; AccuracyConfig requires step_back_threshold < threshold.
- Carriers: {id, level phrase|sentence, template with exactly one ___, ipa: one list of phoneme ids per carrier word}; Carrier.phonemes gives the set for competing-sound filtering. Carriers avoid a/an.
- Words: file stem is injected as the first category; picture_key is 'emoji:<emoji>' so the picture provider can dispatch by scheme; all picture keys are distinct (tested). 254 words: animals 53, food 46, home 36, nature 24, clothing 19, toys 19, vehicles 18, people 15, body 14, numbers 7, places 3. No min_age_months set.
- Transcriptions were hand-transcribed from CMUdict ARPAbet from memory and hand-checked (ARPAbet kept as a comment on each word), not pulled programmatically; TASK-3's cmudict mapping should verify them. Where CMUdict lists variants I took one (bow B OW1, octopus AA1 K T AH0 P AH0 S, giraffe JH ER0 AE1 F). Syllables follow maximal onset (basket = ba-sket); a content test checks one vowel per syllable.
- Age bands: loader checks the last band is open (null), the rest strictly increase, and ranges are [low, high].
- Citations are from memory; page numbers and Bowen's exact table title should be checked when the SLP reviews (TASK-26).
- pyyaml==6.0.3 added (already in the lock via uvicorn[standard]).

Validation: make test (ruff, 61 pytest passed + 4 xfailed, tsc, vitest); make types-check clean; make export-reference prints the tables; uvicorn starts on shipped content (/api/health ok) and exits with 'content/words/animals.yaml: id cat: unknown phoneme id(s) in ipa: zz_fake' on a broken copy.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Reference data layer and seed content. app/reference has the section 5 models, scheduler Config models and a loader that validates content/ and runs the cross-file checks, wired into create_app so bad content stops startup with file and entry named. Seed: 24 consonants (Crowe & McLeod 2020 ages, Shriberg 1993 groups) + 17 vowels, 9 sourced processes (Bowen 2011), 3 approaches, 18 carriers, age defaults, 254 words, empty pairs.yaml. make export-reference prints the SLP table. AC5 caveat: initial consonant deletion, backing, deaffrication and vocalization had no citable elimination age; they are held out in content/pending with xfail tests and reported to the coordinator. Verified with make test, types-check, export-reference and a real uvicorn start on good and broken content.
<!-- SECTION:FINAL_SUMMARY:END -->
