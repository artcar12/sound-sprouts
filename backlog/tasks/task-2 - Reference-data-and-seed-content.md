---
id: TASK-2
title: Reference data and seed content
status: To Do
assignee: []
created_date: '2026-11-05 19:28'
updated_date: '2026-11-05 19:37'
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
- [ ] #1 Pydantic models for Review, Phoneme, Substitution, Process, Approach, Word, PairSet, carrier templates and age-default bands match SPEC.md section 5 (version 1.2); Phoneme, Process and Approach each carry source and a Review block; age-default bands carry no review block
- [ ] #2 YAML loader validates every file in content/ and runs cross-file checks: every phoneme id in word transcriptions, substitutions, pairs and processes resolves; approach activity ids are in the fixed known-activity list (say_it, minimal_pairs, listening) and scheduler ids in the fixed known-scheduler list (accuracy, time_based); each approach's scheduler config validates against the Config model for accuracy or time_based defined in this task (decision logic stays in TASK-12). Any invalid file or broken reference fails startup loudly with a message naming the file and entry
- [ ] #3 Reference cross-check tests (SPEC.md section 20) cover the shipped content and at least one broken-fixture case per check
- [ ] #4 phonemes.yaml covers US English consonants with Shriberg Early/Middle/Late 8 groupings and Crowe & McLeod 2020 mastery ages, plus vowels with no norms; every entry cites its source and is review.status: unreviewed; a mastery age that cannot be sourced is null with a note, never invented
- [ ] #5 processes.yaml covers the 13 processes in section 5.2 with parent-friendly descriptions, examples, substitutions (classes like velar allowed) and an elimination age sourced for every process (any process that cannot be sourced is reported to the coordinator, not invented); all review.status: unreviewed
- [ ] #6 approaches.yaml contains traditional, minimal_pairs and cycles with the activities, session templates, target kinds and scheduler configs from section 5.3, each with a source and review.status: unreviewed
- [ ] #7 carriers.yaml provides phrase and sentence templates; age_defaults.yaml matches section 5.6
- [ ] #8 Word bank under content/words/*.yaml has 150 to 300 picturable early-vocabulary words grouped by category, each with syllabified IPA from CMUdict (hand-checked), an emoji picture_key and source: seed; pairs.yaml exists for hand-authored pairs
- [ ] #9 make export-reference prints a table of norms, processes and approach defaults with sources and review status, suitable for the SLP to mark up
<!-- AC:END -->
