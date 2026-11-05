---
id: TASK-2
title: Reference data and seed content
status: To Do
assignee: []
created_date: '2026-11-05 19:28'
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

Clinical honesty rules: every clinical value ships with review.status: unreviewed; no invented norm or elimination ages; cite the source per entry; if a value cannot be sourced, leave it null with a note. The child's SLP reviews this data later (open item). Vowels go in phonemes.yaml so every word transcription resolves, but carry no norms. Word transcriptions come from CMUdict (BSD, US English) and are hand-checked.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Pydantic models for Review, Phoneme, Substitution, Process, Approach (with SchedulerRef), Word, PairSet, carrier templates and age-default bands match SPEC.md section 5, with a Review block on every clinical entry
- [ ] #2 YAML loader validates every file in content/ and runs cross-file checks (every phoneme id in word transcriptions, substitutions, pairs and processes resolves; approach activity ids and scheduler ids are known; scheduler config validates against the scheduler's Config); any invalid file or broken reference fails startup loudly with a message naming the file and entry
- [ ] #3 Reference cross-check tests (SPEC.md section 20) cover the shipped content and at least one broken-fixture case per check
- [ ] #4 phonemes.yaml covers US English consonants with Shriberg Early/Middle/Late 8 groupings and Crowe & McLeod 2020 mastery ages, plus vowels with no norms; every entry cites its source and is review.status: unreviewed; no invented ages (unsourced values are null with a note)
- [ ] #5 processes.yaml covers the 13 processes in section 5.2 with parent-friendly descriptions, examples, substitutions (classes like velar allowed) and sourced elimination ages; all unreviewed
- [ ] #6 approaches.yaml contains traditional, minimal_pairs and cycles with the activities, session templates, target kinds and scheduler configs from section 5.3
- [ ] #7 carriers.yaml provides phrase and sentence templates; age_defaults.yaml matches section 5.6
- [ ] #8 Word bank under content/words/*.yaml has 150 to 300 picturable early-vocabulary words grouped by category, each with syllabified IPA from CMUdict (hand-checked), an emoji picture_key and source: seed; pairs.yaml exists for hand-authored pairs
- [ ] #9 make export-reference prints a table of norms and processes with sources and review status, suitable for the SLP to mark up
<!-- AC:END -->
