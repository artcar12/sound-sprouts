---
id: TASK-2
title: Reference data and seed content
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:28'
updated_date: '2026-11-05 20:23'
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

Clinical honesty rules: every clinical entry (phonemes, processes, approaches) ships with review.status: unreviewed and cites its source; no invented norm or elimination ages. Phoneme.mastery_age_months and Process.elimination_age_months are the only nullable norm values: an age that cannot be sourced (for a process, e.g. one usually described as atypical) is left null with a review note saying why, never invented (SPEC 1.5). age_defaults is a product setting and carries no review block. The child's SLP reviews this data later (open item). Vowels go in phonemes.yaml so every word transcription resolves, but carry no norms. Word transcriptions come from CMUdict (BSD, US English) and are hand-checked.

Activity and scheduler ids: the activity registry is built in TASK-3 and listening plus the scheduler decision logic are Stage 2 (TASK-11, TASK-12). So this task checks approach activity ids and scheduler ids against fixed known-id lists (activities say_it, minimal_pairs, listening; schedulers accuracy, time_based) and defines the Config models for accuracy and time_based so scheduler config validates now. The registry-based check is TASK-3's.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Pydantic models for Review, Phoneme, Substitution, Process, Approach, Word, PairSet, carrier templates and age-default bands match SPEC.md section 5 (version 1.5); Phoneme, Process and Approach each carry source and a Review block; age-default bands carry no review block
- [x] #2 YAML loader validates every file in content/ and runs cross-file checks: every phoneme id in word transcriptions, substitutions, pairs and processes resolves; approach activity ids are in the fixed known-activity list (say_it, minimal_pairs, listening) and scheduler ids in the fixed known-scheduler list (accuracy, time_based); each approach's scheduler config validates against the Config model for accuracy or time_based defined in this task (decision logic stays in TASK-12). Any invalid file or broken reference fails startup loudly with a message naming the file and entry
- [x] #3 Reference cross-check tests (SPEC.md section 20) cover the shipped content and at least one broken-fixture case per check
- [x] #4 phonemes.yaml covers US English consonants with Shriberg Early/Middle/Late 8 groupings and Crowe & McLeod 2020 mastery ages, plus vowels with no norms; every entry cites its source and is review.status: unreviewed; a mastery age that cannot be sourced is null with a note, never invented
- [x] #5 processes.yaml covers the 13 processes in section 5.2 with parent-friendly descriptions, examples, substitutions (classes like velar allowed) and an elimination age sourced per entry; a process whose elimination age cannot be sourced (e.g. an atypical process) ships with elimination_age_months: null and a review note saying why, never an invented value; all review.status: unreviewed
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

8. Follow-up (coordinator decision, SPEC 1.5): elimination_age_months nullable with a required review note; the 4 unsourced processes move into processes.yaml with null ages, content/pending removed, xfail tests become passing tests, export shows blank ages with notes.

9. Review fix round 1: band-complete mastery ages, SPEC 1.6 edits, no hw: ids in content pairs, word source and vowel-per-syllable checks in the loader, consonant harmony substitutions emptied, five ambiguous picture words swapped or dropped, broken-fixture cases for every remaining check.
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

Coordinator decision (follow-up commit, SPEC 1.5): Process.elimination_age_months is nullable, same rule as phoneme norms: cite per entry, or null with a review note saying why, never invented. Initial consonant deletion, backing, deaffrication and vocalization moved from content/pending (now deleted) into processes.yaml with elimination_age_months: null; their review notes say no citable elimination age was found, and for ICD and backing that they are usually described as atypical. Their source field reads 'No citable source found for an elimination age; process listed in SPEC 5.2' since source is required. The model rejects a null age without a review note (broken-fixture test); a missing field still fails (null must be explicit). The four xfail tests now pass; all 13 SPEC 5.2 processes ship. make export-reference shows those rows last with a blank age and the note visible. This supersedes the earlier note about content/pending and xfail tests. SPEC 5.2 prose also updated to say 'or null with a review note'. AC1 now says version 1.5, AC5 text and the description updated to match.

Review fix round 1 (step 2 reviewer FAIL, 2 medium + 8 low; coordinator decisions on 1, 3, 4, 5, 6, 10). Supersedes earlier notes where they differ:
- Mastery ages are now the age by which the Crowe & McLeod band is complete (start of the next band: 2;0-2;11 -> 36, 3;0-3;11 -> 48, 4;0-4;11 -> 60, 5;0-5;11 -> 72, 6;0-6;11 -> 84), band kept in each review note. Coordinator decision: the band start made beyond_typical fire a year before the source supports, and band-complete matches the 'gone by' reading of the Bowen process ages. A test pins one consonant per band.
- SPEC 1.6: null mastery or elimination age gives no age-norm flag (section 8); cluster reduction example is snow/no (5.5 and changelog 1.4); Substitution.in_cluster true = clusters only, false = singletons only, absent = either (5.2 comment, model unchanged); vocalic r (er, axr) counts as /r/ for target word selection and position detection though it carries no norm (5.1; TASK-3 implements it).
- pairs.yaml may only name seed words: the hw: exemption is gone (household words are household-scoped DB rows).
- The loader now requires source: seed for words in content/ and exactly one vowel per syllable, with broken-fixture cases.
- consonant_harmony ships with substitutions: [] and a review note: its substitutions are context-dependent (the matching sound must be elsewhere in the word) and need a machine-readable context marker before pairs can be derived (its old t->k and d->g duplicated backing's). Examples kept.
- Words: pirate, fog and game dropped; sea -> wave and bag -> purse (same emoji). Bank is 251 words: animals 53, food 46, home 36, nature 23, clothing 19, toys 18, vehicles 18, body 14, people 14, numbers 7, places 3.
- Age band errors now name the offending band (entry N).
- New broken-fixture cases: hw: id in pairs, phoneme id clashing with a class name, class with no members, non-last null band, non-increasing bands, range low > high, consonant without place, vowel-less syllable, household source in content, top level not a list, no word files.
Validation: make test (79 passed), make types-check, make export-reference.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Reference data layer and seed content. app/reference has the section 5 models, scheduler Config models and a loader that validates content/ and runs the cross-file checks, wired into create_app so bad content stops startup with file and entry named. Seed: 24 consonants (Crowe & McLeod 2020 band-complete ages, Shriberg 1993 groups) + 17 vowels, all 13 processes (9 with Bowen 2011 ages, 4 with a null age and a note per SPEC 1.5), 3 approaches, 18 carriers, age defaults, 251 words, empty pairs.yaml. make export-reference prints the SLP table. Review fix round 1 applied (SPEC 1.6). Verified with make test (79 passed), types-check, export-reference and a real uvicorn start on good and broken content.
<!-- SECTION:FINAL_SUMMARY:END -->
