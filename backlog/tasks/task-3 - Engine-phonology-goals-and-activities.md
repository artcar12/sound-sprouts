---
id: TASK-3
title: 'Engine: phonology, goals and activities'
status: To Do
assignee: []
created_date: '2026-11-05 19:28'
updated_date: '2026-11-05 19:37'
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
- [ ] #1 phonology.py detects phoneme positions (initial, medial, final) from syllabified transcriptions with a separate in_cluster flag, so /s/ in stop and /s/ in sun are distinct
- [ ] #2 Pair derivation finds word pairs one edit apart (substitution, insertion or deletion) at a known position where the edit matches a process substitution, including deletion pairs (boat/bow, snow/so) and class expansion (velar to its member phonemes); pairs.yaml entries override or add; pairs whose words lack a resolved picture are reported as needs a picture instead of used
- [ ] #3 cmudict.py maps ARPAbet to phoneme ids and syllabifies, so a new word gets a transcription the loader accepts
- [ ] #4 PictureProvider protocol with an emoji implementation and a chain hook for parent uploads; words with no picture are excluded from word lists and pairs and are listable as unpicturable
- [ ] #5 goals.py turns a pick-from-lists goal (process, sound, or sound + position) into draft targets with word lists from the word bank, with no LLM
- [ ] #6 Age-norm flags (typical_for_age / beyond_typical) are computed from the child's current age in months against mastery_age_months and elimination_age_months, never stored, and recomputed on each call; each flag carries the review status of the norm it came from so unreviewed norms can be labeled
- [ ] #7 Activity registry with @register_activity; say_it and minimal_pairs round builders declare their levels; say_it wraps phrase and sentence levels in carriers filtered for competing sounds and offers isolation and syllable only when a recorded model exists
- [ ] #8 A startup check confirms every activity id in approaches.yaml is either registered or on an explicit Stage 1 not-yet-implemented list (listening only), and fails loudly otherwise
- [ ] #9 RoundContext per SPEC.md section 9 carries the target, level, word list, pair sets, child settings and interests, and recent attempts; builders avoid repeating a recently used word and prefer words in the child's interest categories when there is a choice
- [ ] #10 Stage 1 session planner builds a SessionPlan from the approach's session_template, the child's active targets, and the attempt goal and time limit from the child's settings; template activities not registered yet (listening) are skipped; it makes no level-change decisions (schedulers are TASK-12)
- [ ] #11 Tests for pair derivation, position detection and age-norm flags (SPEC.md section 20) pass, plus planner tests covering listening being skipped in the minimal_pairs and cycles templates
<!-- AC:END -->
