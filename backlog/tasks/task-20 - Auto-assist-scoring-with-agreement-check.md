---
id: TASK-20
title: Auto-assist scoring with agreement check
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:30'
updated_date: '2026-11-08 22:18'
labels: []
milestone: m-3
dependencies:
  - TASK-19
references:
  - docs/SPEC.md
ordinal: 20000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Optional per-child pronunciation assessment that suggests a score to the parent (SPEC.md section 15). The parent tap stays the score of record; auto-assist never gives child-facing feedback.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Auto suggestions show to the parent with an agreement score (percent agreement and Cohen's kappa) per child (Stage 4 done when)
- [x] #2 Auto-assist never produces child-facing feedback
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Provider interface app/speech/assess.py: PronunciationAssessor protocol (name, ready, assess(audio, content_type, expected, age_months) -> AssessResult), NoneAssessor (production default), FakeAssessor (deterministic), make_assessor from AUTO_ASSIST_PROVIDER=none|fake|azure (azure fails at startup pointing at TASK-19). No network.
2. Per-child opt-in: Child.auto_assist column (default false) with an alembic migration, in ChildOut and ChildPatch; kept outside ChildSettings so age-band moves and offers never touch it and toggling it does not make settings custom.
3. Attempt recording upload POST /api/sessions/{id}/recordings (kind attempt_recording) so an attempt can carry the child's recording.
4. Storage: the existing Attempt.auto_suggestion JSON column ({provider, result, score, phonemes, created_at}); written in a background task after an attempt batch commits, for new scored parent-tapped attempts with an attempt_recording, only when the child opted in and the provider is ready; never touches Attempt.result.
5. Agreement: pure percent agreement and Cohen's kappa (app/engine/agreement.py); GET /api/children/{id}/auto-assist/agreement?start&end&tz with n, min_pairs (20), confusion counts, recent pairs; null below min n.
6. Frontend: ChildPage auto-assist panel (parent mode only), opt-in checkbox in ChildForm, both term sets, kid mode untouched.
7. Tests first: kappa/percent units, provider selection, gate, API store/agreement/isolation/min n, AC2 payload tests, vitest panel/toggle/kid-mode absence.
8. SPEC 15 expanded, 6/7/19 updated, version 1.42; make types; make test; commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dependency: TASK-20 depends on TASK-19 (Azure Speech), which waits on the owner's Azure account (TASK-27). Coordinator decision: build TASK-20 now behind the PronunciationAssessor interface with a deterministic fake provider and an unconfigured (none) production default; TASK-19 plugs Azure in. The backlog dependency is left as it is.

Decisions:
- Opt-in is a Child.auto_assist column (migration d7a3f9e1c2b5), not a ChildSettings key: ChildSettings is copied from age bands (apply_band replaces it, band offers compare it, any edit makes it custom), and the opt-in must survive a band move and must not make settings custom. PATCH /children/{id} takes auto_assist; ChildSettings still refuses the key (extra=forbid).
- Storage is the existing Attempt.auto_suggestion JSON column from the first schema ({provider, result, score, phonemes, created_at}); no new table. Attempt.result is never touched; assessed attempts keep scorer=parent.
- Suggestions are written in a background task of the attempt batch request, right after it commits, for the attempts that batch logged; resent batches log nothing new so nothing is assessed twice; nothing is overwritten. No parent-triggered assess call (a retry route can come with TASK-19 if Azure failures need it).
- Gate: child opted in, provider ready (not none), scorer parent with a result, recording is attempt_recording media of the child's household. A parent's model recording (word_recording) attached to an attempt is never assessed.
- Added POST /api/sessions/{id}/recordings (kind attempt_recording): nothing could create attempt recordings before. Kid mode does not capture recordings yet; that is follow-up work outside this ticket.
- Minimum n = 20 pairs: percent and kappa null below it; n, counts and recent suggestions always returned. Kappa null when chance agreement is 1 (single category on both sides).
- Agreement range: optional start/end whole days in tz (default UTC, both open by default); start after end is 422 agreement_range_invalid (new code), bad tz 422 unknown_timezone.
- Display: child page panel only while opted in (parent mode), plain-language reading plus Landis-Koch kappa band; nothing in kid mode, not even the gated parent menu. AttemptOut (parent attempt list) carries auto_suggestion.
- Score to result thresholds for score-only providers: 80+ correct, 50+ close.
- AUTO_ASSIST_PROVIDER=azure stops the app at startup with an error naming TASK-19.

Validation: make test green on the first run: ruff clean, pytest 1271 passed (was 1220), tsc clean, vitest 28 files 464 passed (was 454).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Auto-assist scoring behind a PronunciationAssessor interface (none default, deterministic fake, azure refused until TASK-19), per-child opt-in column with migration, attempt recording upload, server-gated suggestions stored in Attempt.auto_suggestion after each batch without touching the parent's score, an agreement route with percent agreement and Cohen's kappa (null below 20 pairs), a child-page panel and form checkbox in both term sets, and nothing of it in kid mode. SPEC 1.42. Verified with make test (pytest 1271, vitest 464), including hand-computed kappa cases, gate and isolation API tests, a key scan of every kid-mode payload and a vitest that renders an opted-in child's session.
<!-- SECTION:FINAL_SUMMARY:END -->
