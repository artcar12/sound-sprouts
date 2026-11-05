---
id: TASK-4
title: 'Data model, API, auth and sessions'
status: To Do
assignee: []
created_date: '2026-11-05 19:29'
updated_date: '2026-11-05 19:37'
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
- [ ] #1 SQLModel tables per SPEC.md section 6, including WORD_RECORDING, Attempt.client_id as a unique UUID, in_cluster on TARGET, Child.scheduler_state, no stored norm flag or age, and Literal fields as Enum(native_enum=False); Alembic migrations create them. Pair sets stay Pydantic reference models (section 5.5) and are not a table; TARGET_WORD stores only pair_set_id
- [ ] #2 Auth per section 18: email + argon2 password, server-side sessions in SQLite, HttpOnly + Secure + SameSite=Lax cookie, CSRF custom header required on state-changing requests; one household and one login are seeded; signup is closed
- [ ] #3 Every child-scoped route goes through a household-membership dependency; household isolation tests (section 20) assert no endpoint returns another household's data
- [ ] #4 GET /api/media/{key} checks the caller's membership in the file's owning household and streams it; nothing under media/ is served directly; media authorization tests (section 20) pass
- [ ] #5 Child profile CRUD computes age from DOB on demand and copies settings from the matching age_defaults band (settings_source age_default, switching to custom on edit); when a child crosses into a new age band the API offers the new defaults and never applies them silently to a custom profile
- [ ] #6 Goal endpoints support pick-from-lists drafts, review and approve, creating targets with word lists; parent word recordings and picture uploads are stored per household, and an uploaded picture resolves first through the PictureProvider chain (uploads, then emoji) so the word leaves the unpicturable list and becomes usable in word lists and pairs
- [ ] #7 Reference and goal-review responses expose each norm's, process's and approach's review status, and each age-norm flag's source review status, so the frontend can label unreviewed entries
- [ ] #8 POST /children/{id}/sessions builds the plan with the Stage 1 planner (TASK-3) and returns rounds as a union discriminated on activity_id, so the generated TypeScript is a tagged union (SPEC.md sections 9 and 10)
- [ ] #9 Session lifecycle per section 10: starting a session closes any open one for the child (ended_at = last attempt time); POST /sessions/{id}/end is idempotent; attempt batches are idempotent through client_id; attempt idempotency tests (section 20) pass
- [ ] #10 A startup check reports database rows whose reference ids no longer exist in the loaded YAML
<!-- AC:END -->
