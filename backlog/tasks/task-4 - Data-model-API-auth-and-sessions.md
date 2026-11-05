---
id: TASK-4
title: 'Data model, API, auth and sessions'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-05 19:29'
updated_date: '2026-11-05 23:24'
labels: []
milestone: m-0
dependencies:
  - TASK-3
references:
  - docs/SPEC.md
ordinal: 4000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The persistent backend: tables, migrations, login, households and the practice session API. Implements SPEC.md section 6 (data model and notes), section 7 (child profiles and age defaults), section 10 (sessions, scoring, session lifecycle), section 18 (auth, households, media access) and the stage 1 routers from section 3 (auth, children, goals, targets, sessions, attempts, media, reference).

Stage 1 seeds one household and one login; signup stays closed. Test data uses obviously fake children only.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 SQLModel tables per SPEC.md section 6, including WORD_RECORDING, Attempt.client_id as a unique UUID, in_cluster on TARGET, Child.scheduler_state, no stored norm flag or age, and Literal fields as Enum(native_enum=False); Alembic migrations create them. Pair sets stay Pydantic reference models (section 5.5) and are not a table; TARGET_WORD stores only pair_set_id
- [x] #2 Auth per section 18: email + argon2 password, server-side sessions in SQLite, HttpOnly + Secure + SameSite=Lax cookie, CSRF custom header required on state-changing requests; one household and one login are seeded; signup is closed
- [x] #3 Every child-scoped route goes through a household-membership dependency; household isolation tests (section 20) assert no endpoint returns another household's data
- [x] #4 GET /api/media/{key} checks the caller's membership in the file's owning household and streams it; nothing under media/ is served directly; media authorization tests (section 20) pass
- [x] #5 Child profile CRUD computes age from DOB on demand and copies settings from the matching age_defaults band (settings_source age_default, switching to custom on edit); when a child crosses into a new age band the API offers the new defaults and never applies them silently to a custom profile
- [x] #6 Goal endpoints support pick-from-lists drafts, review and approve, creating targets with word lists; parent word recordings and picture uploads are stored per household, and an uploaded picture resolves first through the PictureProvider chain (uploads, then emoji) so the word leaves the unpicturable list and becomes usable in word lists and pairs
- [x] #7 Reference and goal-review responses expose each norm's, process's and approach's review status, and each age-norm flag's source review status, so the frontend can label unreviewed entries
- [x] #8 POST /children/{id}/sessions builds the plan with the Stage 1 planner (TASK-3) and returns rounds as a union discriminated on activity_id, so the generated TypeScript is a tagged union (SPEC.md sections 9 and 10)
- [x] #9 Session lifecycle per section 10: starting a session closes any open one for the child (ended_at = last attempt time); POST /sessions/{id}/end is idempotent; attempt batches are idempotent through client_id; attempt idempotency tests (section 20) pass
- [x] #10 A startup check reports database rows whose reference ids no longer exist in the loaded YAML
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Deps (sqlmodel, alembic, argon2-cffi, python-multipart, pinned); DATABASE_URL, COOKIE_SECURE in Settings and .env.example.
2. app/models: SQLModel tables for every SPEC 6 entity (Literal fields as Enum(native_enum=False), UTC datetimes), plus auth_session, media_file and picture_upload support tables; app/db.py engine + session dependency.
3. Alembic in migrations/ (batch mode for SQLite), initial migration; make migrate / make migration; test that upgrade from empty matches the models.
4. Tests first (SPEC 20): household isolation sweep over the route table, auth-required sweep, media authorization, attempt idempotency, session lifecycle, CSRF, auth, settings/age bands, approach change, manual level override, flags never stored, dangling-id check.
5. Auth router (login/logout/me, argon2, server-side sessions, cookie flags, CSRF header dependency on every state-changing /api request); membership dependency; seed script (make seed) with credentials from env or CLI.
6. Routers: households (words, unpicturable list, picture uploads, word recordings), children (CRUD, age defaults, band offer, approach change), goals (pick-from-lists draft, edit, approve, archive; seam for TASK-5), targets (manual override), sessions (plan via TASK-3 planner, rounds as discriminated union, stale close, idempotent end), attempts (idempotent batches), media, reference.
7. Upload picture provider at the head of the chain; WordBank built once per request.
8. Startup check for dangling reference ids (accepts hw: and model: ids).
9. make types, make test, spec changelog for any schema additions, notes, commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Route table (all under /api; every route needs a login except POST /auth/login and GET /health; every state-changing request needs X-Requested-With):
- auth: POST /auth/login (public), POST /auth/logout, GET /auth/me
- reference: GET /reference (phonemes, processes, approaches with review; carriers, age_defaults, activities with levels)
- households (membership of {household_id}): GET /households, GET /households/{id}/words, GET /households/{id}/words/unpicturable, PUT|DELETE /households/{id}/pictures/{word_id}, GET|POST /households/{id}/recordings, DELETE /households/{id}/recordings/{recording_id}
- children (membership of the child's household): GET|POST /children, GET|PATCH|DELETE /children/{id}, POST /children/{id}/age-defaults {apply|dismiss}, GET /children/{id}/approach-change?approach_id=, POST /children/{id}/approach
- goals: GET /children/{id}/goals, POST /children/{id}/goals/from-lists, GET /goals/{id}, PUT /goals/{id}/targets, POST /goals/{id}/approve, POST /goals/{id}/archive
- targets: GET /children/{id}/targets, GET|PATCH /targets/{id}, GET /targets/{id}/level-changes
- sessions: POST|GET /children/{id}/sessions, GET /sessions/{id}, POST /sessions/{id}/end, POST|GET /sessions/{id}/attempts
- media: GET /media/{key} (membership of the file's household)

Decisions the spec did not settle (SPEC 1.9 records the data-model ones):
- Support tables auth_session (sha256 of the cookie token, 30-day fixed expiry, SESSION_DAYS), media_file (every file, owning household, sniffed content type) and picture_upload (household picture per word id, unique per household+word). Child.settings_band (band label to_47/to_59/open) drives band-crossing offers. LevelChange gets nullable from_status/to_status; reasons manual, approach_change, scheduler. Goal.created_at added.
- Another household's ids are 404, never 403, so existence can't be probed. A non-member media key is 404 too.
- CSRF: X-Requested-With with any non-empty value, required on every non-GET/HEAD/OPTIONS /api request, login included; enforced as an api_router dependency reading the header from the request, so it stays out of the OpenAPI params. web/src/api/client.ts now sends it by default.
- Cookie ss_session: HttpOnly, SameSite=Lax, Path=/, Secure unless COOKIE_SECURE=false (local http). Unknown email verifies against a dummy hash so timing matches a wrong password. Tests use cheap argon2 params via a fixture; production uses argon2-cffi defaults with rehash-on-login.
- Literal columns are Enum(native_enum=False) without CHECK constraints; the API validates values. Datetimes are naive UTC in SQLite, aware UTC in Python (UTCDateTime type). Attempt.client_id is a UUID column with a unique constraint. FKs are ON DELETE CASCADE from household/child down (PRAGMA foreign_keys=ON), so DELETE /children/{id} removes goals, targets, sessions, attempts, Stage 2-4 rows and attempt recording files; household recordings and pictures stay.
- Uploads: content type is sniffed from the bytes (png, jpeg, webp, gif for pictures; webm, mp4, ogg, wav, mpeg, aac for recordings), never trusted from the client; SVG/HTML refused. 5 MB images, 10 MB audio. Files at MEDIA_DIR/<household_id>/<random key>; keys must match ^[A-Za-z0-9_-]{16,64}$ before a path is built. Served with nosniff, a sandbox CSP and private caching. Replacing a picture deletes the old file.
- Recording word ids: a word in the household bank, or model:<isolation|syllable>:<consonant id>:<label>. The newest recording per word id is the model.
- Age bands: an age_default child crossing a band gets the new band's settings applied on the next read (nothing custom to lose); a custom child gets band_offer until it applies or dismisses (dismiss records the band so the offer stops). Editing settings records the current band. Today = the server clock's UTC date (a Clock dependency the tests move).
- Goals: GOAL.proposal stores {targets: [kind, ids, position, in_cluster, level, words], unmapped} only. Flags, pair details, pairs_needing_picture and the unpicturable list are recomputed on every read. Edits (PUT /goals/{id}/targets) are validated: known picturable words, contrast words need a resolving pair set that contains them, level supported by the child's approach. Approve re-validates, creates targets + target_words and links them via goal_id. 'Regenerate' is replaces_goal_id on create (old draft archived). Approved/archived goals can't be edited or approved (409). Archiving a goal leaves its targets alone.
- TASK-5 seam: app/api/goals.py save_draft(db, child, source, targets, now, input_text=, unmapped=, replaces=) + stored_targets(draft) + goal_out; TASK-5 adds POST /children/{id}/goals/from-slp-text there.
- Approach change: preview via GET approach-change; POST refuses (409) when targets of unsupported kinds exist unless archive_unsupported=true. Kept targets (non-archived, supported kind) keep level, scheduler_state reset to {}, LevelChange(approach_change, same level); unsupported ones get LevelChange(approach_change, to_status archived). Child.scheduler_state is reset too. Same approach is a no-op.
- Manual override: PATCH /targets/{id} level must be in the union of levels of the registered activities in the child's approach (static levels; say_it's isolation needs a recording at plan time, which the planner reports). Status changes log a LevelChange with from/to status.
- Sessions: start refreshes age defaults, closes every open session of the child (ended_at = max attempt time, or started_at), then plans; an empty plan is 409 with the planner's skipped reasons. Stored plan JSON = {plan, rounds}, so GET /sessions/{id} returns the same rounds. Recent attempts = the child's last 50, newest first. End returns a summary (attempt_count, scored counts, suggestions [] until Stage 2) and is idempotent.
- Attempts: a batch (1-500) is validated as a whole (activity registered; scored activities need a result, unscored must have none; target belongs to the session's child; word ids and heard_word_id resolve incl. hw:/model:; error type is a process id, distortion or other; recording_key is the household's media) and refused with 422 listing every problem, logging nothing. Duplicates (already logged anywhere, or repeated in the batch) are reported, never re-logged; a unique-constraint race is retried once. created_at from the client is clamped to [session start, now] (naive = UTC). Attempts arriving after the session ended are still logged and don't move ended_at.
- Startup check (AC10) runs in the lifespan hook (not create_app, so the OpenAPI export never opens a DB), logs warnings, stores app.state.dangling_ids, and tolerates an unmigrated DB. Checks child.approach_id, target process/phoneme, target_word word_id and pair_set_id (manual ids or derived:<process>:<a>:<b> with any split of word ids containing ':'), word_recording and picture_upload word_id, attempt word_id/heard_word_id/activity_id/error_process_id. hw: ids must belong to the row's own household. Draft proposals are not checked (re-validated on edit/approve).
- Seed: app/seed.py seed_household (password >= 12 chars, duplicate email refused); scripts/seed.py / make seed EMAIL=.. HOUSEHOLD=.. with SEED_PASSWORD or a getpass prompt.
- make dev now runs make migrate first; make migrate, make migration MSG=.., make seed added. Alembic env reads DATABASE_URL from Settings (or sqlalchemy.url when a caller sets it) with render_as_batch for SQLite.

Belongs to other tickets: frontend use of these routes (TASK-6/7), schedulers' evaluate on session close and suggestions (TASK-12/13), household word creation UI and CMUdict path (TASK-15), attempt recordings upload (no route yet; Attempt.recording_key accepts an existing household media key), rater link exception (TASK-16), data export/retention (TASK-22).

Validation: make test (ruff, 567 pytest incl. 140 API tests, tsc, vitest) green; make types regenerated schema.d.ts with SessionStart.rounds as SayItRound | MinimalPairsRound tagged on activity_id; alembic upgrade from empty + compare_metadata empty (test); make migrate + make seed + uvicorn login/child/goal/approve/session by curl; make dev served /api/health through the Vite proxy.

Review round 1 fixes (SPEC 1.10):
1. Kind check: drafts (from-lists), edits and approval refuse a target kind the child's approach doesn't list in target_kinds (422 naming the approaches that take it).
2. Approach change: a kept target whose level the new approach can't run moves to the nearest supported level (next lower, else next higher) with LevelChange(approach_change, old -> new); the preview lists these in level_moves {target_id, from_level, to_level}. SPEC 7 states the rule.
3. PATCH /targets/{id}: reactivating (status -> active) needs a kind the approach takes and a level it supports.
4. Attempts: level must be one the activity runs; recording_key must be a household media file of an audio kind.
5. Each draft target needs at least one role=target word on edit and approve (a fresh draft may still have none; approval then refuses it).
6. Recent attempts for word selection are ordered by arrival (Attempt.id), not created_at; created_at stays the clamped client time for display and for ended_at.
7. Isolation sweep asserts exactly 404; new CSRF sweep over every non-GET operation in the OpenAPI schema (all 403 without the header).
8. Band crossing (coordinator confirmed): age-default profiles follow their band automatically, custom ones only get an offer. New nullable Child.settings_moved_from (band label) records the band an automatic move came from; ChildOut.settings_moved_from returns that band's settings until POST age-defaults {action: acknowledge} (apply, dismiss and settings edits also clear it). A run of moves keeps the earliest unacknowledged band. Migration 'child settings_moved_from'.
9. .env.example ships COOKIE_SECURE=true; make dev runs uvicorn with COOKIE_SECURE=false for local http.
Validation: make test (592 pytest), make types-check clean after commit.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Persistent backend: SQLModel tables for every SPEC 6 entity plus auth_session, media_file and picture_upload (SPEC 1.9), Alembic initial migration, argon2 logins with server-side sessions and CSRF header, seed command, household-membership dependencies, and routers for auth, reference, households (words, unpicturable list, picture uploads, recordings), children (age bands, offers, approach change), goals (pick-from-lists draft, edit, approve), targets (manual override), sessions (planner rounds as a tagged union, lifecycle) and idempotent attempts, media streaming, and the dangling-reference startup check. Verified with make test (567 pytest incl. 140 API tests: isolation sweep over the route table, media auth, attempt idempotency, lifecycle, CSRF, auth, age bands, approach change, flags never stored, migrations), make types, and a manual make migrate/seed/dev run.
<!-- SECTION:FINAL_SUMMARY:END -->
