---
id: TASK-4
title: 'Data model, API, auth and sessions'
status: To Do
assignee: []
created_date: '2026-11-05 19:29'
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
- [ ] #1 SQLModel tables per SPEC.md section 6, including WORD_RECORDING, Attempt.client_id as a unique UUID, in_cluster on targets and pair sets, Child.scheduler_state, no stored norm flag or age, and Literal fields as Enum(native_enum=False); Alembic migrations create them
- [ ] #2 Auth per section 18: email + argon2 password, server-side sessions in SQLite, HttpOnly + Secure + SameSite=Lax cookie, CSRF custom header required on state-changing requests; one household and one login are seeded; signup is closed
- [ ] #3 Every child-scoped route goes through a household-membership dependency; household isolation tests (section 20) assert no endpoint returns another household's data
- [ ] #4 GET /api/media/{key} checks the caller's membership in the file's owning household and streams it; nothing under media/ is served directly; media authorization tests (section 20) pass
- [ ] #5 Child profile CRUD computes age from DOB on demand and copies settings from the matching age_defaults band (settings_source age_default, switching to custom on edit)
- [ ] #6 Goal endpoints support pick-from-lists drafts, review and approve, creating targets with word lists; parent picture uploads and word recordings are stored per household
- [ ] #7 Session lifecycle per section 10: starting a session closes any open one for the child (ended_at = last attempt time); POST /sessions/{id}/end is idempotent; attempt batches are idempotent through client_id; attempt idempotency tests (section 20) pass
- [ ] #8 A startup check reports database rows whose reference ids no longer exist in the loaded YAML
<!-- AC:END -->
