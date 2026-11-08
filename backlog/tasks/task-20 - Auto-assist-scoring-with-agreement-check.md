---
id: TASK-20
title: Auto-assist scoring with agreement check
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:30'
updated_date: '2026-11-08 23:23'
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

Fix round 1 (review findings 1 to 3, SPEC 1.43):
- Finding 1: MediaFile.child_id (nullable FK to child, ON DELETE CASCADE, indexed; migration e2b6c8d4f1a3, which fills it for existing attempt recordings from the attempt that names them; one no attempt names stays null). POST /api/sessions/{id}/recordings sets it (store_upload takes child_id). delete_child removes every media row naming the child plus every key the child's attempts name (rows from before the column), deletes the files, and flushes before deleting the child so the DB cascade does not take the rows first. Test uploads one unattached and one attached recording, adds a sibling's, deletes the child: both rows and files gone, sibling's and the parent's model stay. Migration test covers upgrade backfill and downgrade on existing rows.
- Finding 2: assess_attempts guards db.commit(): rollback, log class name only, continue with the batch. Tests: child deleted while the assessor runs (StaleDataError logged, nothing escapes), and first attempt deleted mid-batch while the second still gets its suggestion.
- Finding 3: test that world_b's attempt naming world_a's attempt_recording is 422 invalid_attempts with nothing stored, plus a planted attempt bypassing validation that the gate still refuses.
- Decision: uploads to an ended session stay allowed (no 409), because queued attempts reach a session after it closed (SPEC 10); refusing would orphan the recording on the client instead.
- Per-child export does not exist yet (SPEC 18 release gate); SPEC 18 now says so, nothing listed.
- Validation: make test green on the first run, pytest 1276 (was 1271), vitest 464.

Fix round 2 (review round 2 finding 5, Critical): batch table rebuilds in migrations cascaded deletes because env.py connected with foreign keys on. migrations/env.py now turns SQLite foreign keys off on the connection before alembic's transaction (checked, since the pragma is a no-op inside one), runs PRAGMA foreign_key_check before commit and raises on any row (deploy then marks the migration failed and the snapshot is restored), and turns them back on after. d7a3f9e1c2b5 uses server_default "0" and now adds child.auto_assist in place. e2b6c8d4f1a3 keeps its batch rebuild on purpose: a plain ALTER TABLE ADD COLUMN ... REFERENCES ... ON DELETE CASCADE works in SQLite, but SQLAlchemy reflection reads ON DELETE only from table-level FOREIGN KEY clauses, so the next batch rebuild of media_file would drop the cascade; the rebuild is safe with the env.py change. TASK-31's b31d5e7a9c40 left unedited (covered by env.py). Tests: every revision stepped up, down and up again over a DB with one row in every table (all columns filled), asserting every row and shared-column value kept and foreign_key_check empty; regression tests for b31d, d7a3 and e2b6 keeping the child's session, attempt, word_recording and picture_upload; a dangling reference fails the migration. Measured on throwaway DBs: before, base to head emptied 17 of 20 tables; after, nothing changed. SPEC 1.44 (19); docs/DEPLOY.md notes the foreign_key_check failure always needs the snapshot restore.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Auto-assist scoring behind a PronunciationAssessor interface (none default, deterministic fake, azure refused until TASK-19), per-child opt-in column with migration, attempt recording upload, server-gated suggestions stored in Attempt.auto_suggestion after each batch without touching the parent's score, an agreement route with percent agreement and Cohen's kappa (null below 20 pairs), a child-page panel and form checkbox in both term sets, and nothing of it in kid mode. SPEC 1.42. Verified with make test (pytest 1271, vitest 464), including hand-computed kappa cases, gate and isolation API tests, a key scan of every kid-mode payload and a vitest that renders an opted-in child's session.
<!-- SECTION:FINAL_SUMMARY:END -->
