---
id: TASK-36
title: >-
  Export, delete and retention hardening, plus consent and backup-expiry
  follow-ups
status: Done
assignee:
  - '@claude'
created_date: '2026-11-09 02:25'
updated_date: '2026-11-11 14:54'
labels:
  - follow-up
dependencies: []
priority: low
ordinal: 44000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Low findings and follow-up notes left after the TASK-22 review (range 749e8e8..389be2f, PASS). Findings:
1. app/data_rights.py:315-332 (delete_household) and app/retention.py:128-131: files and the media/<household_id>/ folder are removed before the database delete is committed. A failed flush or commit (locked DB past the 5 s busy timeout) leaves the household rows but no recordings or pictures on disk, and the user sees a 500. SPEC 18 (removes every file, atomic intent). Same ordering exists in app/api/household_words.py:414-423 (TASK-15 review Low 4) and the older delete routes in households.py and children.py.
2. web/src/parent/PrivacyPage.tsx (DeleteHousehold) calls logout(), which clears the media cache, but the attempt queue in localStorage (ss:attempts-*, ss:attempts-refused:* in web/src/kid/attemptQueue.ts) stays on the device. Those tries can never reach the server and the policy draft says unsent tries stay until they reach the server. SPEC 18 (delete removes everything).
3. tests/api/test_data_rights.py:335-342 (test_delete_household_needs_the_password) and the owner_only case at :344-366 only assert that the child still answers 200. SPEC 20: nothing proves files, memberships or the user survive a refused delete.
Follow-up tickets suggested in the TASK-22 builder report (the consent method itself is an owner decision, see TASK-22 unchecked ACs):
4. Expiry for the media backup media-deleted/ prefix (media-backup.sh keeps deleted files with no expiry, so a delete or retention run never fully leaves the backups) and journal retention. Also listed in docs/COPPA.md open items.
5. Consent step and record for signup and invites, built after the owner picks the method.
6. Optional per-child "no recordings" switch (data minimisation; attempt recordings are only needed for auto-assist).
7. Optional audit log of exports and deletes (who, when) for the security program.
Never put real child data in tests or fixtures.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Household delete and retention commit the database change first and remove files after the commit; a forced commit failure leaves both the rows and the files in place (test per route: delete_household, retention run, household word delete)
- [x] #2 After a successful household delete the device attempt queue keys (ss:attempts-*, ss:attempts-refused:*, ss:attempts-owner:*, ss:session-end:*) for that household are cleared, covered by the delete-flow vitest, and the policy draft wording about unsent tries matches
- [x] #3 A refused household delete (reauth_failed and owner_only) leaves every table count, every media file, memberships and the user unchanged, asserted with table_counts and media_files taken before and after
- [x] #4 The media-deleted/ prefix has an expiry (lifecycle rule or prune step) and the systemd journal has a documented retention, both described in docs/DEPLOY.md and docs/COPPA.md
- [x] #5 Per-child "no recordings" switch is either built (kid mode and uploads respect it, tested) or explicitly dropped with a note in SPEC 18
- [x] #6 Audit log of exports and deletes (who, when, what, no content) is either built with tests or explicitly dropped with a note in SPEC 18
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. #1: queue file removals on the SQLAlchemy session and run them in after_commit (forget on rollback); route every remove_file call (household delete, retention, household word delete, child delete, picture delete/replace, word recording delete, confusion entry delete, probe delete/recording replace) through it; uploads in a rolled-back transaction are removed. Tests force the commit to fail per route.
2. #3: refused household delete tests snapshot table_counts, media_files, memberships and logins.
3. #2: before the delete, ask the server which device-stored session ids belong to the household; after success stop their queues and remove the four key families; vitest; policy wording.
4. #4: prune step in deploy/media-backup.sh (date folders older than MEDIA_DELETED_DAYS, default 90, dry run, counts only) and a journald drop-in installed by install.sh; DEPLOY.md, COPPA.md, deploy config tests.
5. #7: audit_event table (no FKs), written by export/delete/retention routes, owner-only list on the Privacy page, in the household export. #6: Child.record_attempts column, recordings route 422 recording_disabled, child form switch. One migration f5a1c7e3d9b2 with upgrade/downgrade test.
6. #5 blocked on TASK-22 consent method: not built.
7. SPEC 1.47 (6, 15, 18, 19, 20), make types, make test, commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Originating tasks: TASK-22 review Lows 1 to 3 and builder Suggested follow-up tickets; TASK-15 review Low 4 (same file-before-commit ordering). Item 5 depends on the owner decisions tracked under TASK-22.

Built #1 to #4, #6, #7; #5 NOT built: it waits on the owner's choice of consent method (TASK-22). Task stays In Progress for that reason.

Decisions:
- #1: one mechanism instead of per-route reordering: app/media.py remove_file_after_commit / remove_dir_after_commit queue paths in session.info; an after_commit listener removes them, after_transaction_end (root) forgets them. Every former remove_file caller uses it (household delete incl. its folder, retention, child delete, household word delete, picture delete and replace, word recording delete, confusion entry delete, probe delete and recording replace). store_upload also registers its file so a rolled-back transaction removes it (otherwise a failed picture replace left an orphan). Tests (tests/api/test_delete_ordering.py) patch Session.commit to flush then raise OperationalError, assert every table count and file unchanged, then repeat with a working commit.
- #2: localStorage keys carry only a session id, so before the DELETE the page asks GET /api/children and GET /api/sessions/{id} for each stored id; only ids whose child is in the household are cleared after a successful delete (other households and unknown sessions stay). Other devices are not reachable; policy text says so.
- #4: prune by the media-deleted/<YYYY-MM-DD>/ folder date, not object modtime (rclone keeps the original file's modtime, so --min-age would purge a just-deleted old file). MEDIA_DELETED_DAYS in backup.env, default 90, prune runs after every sync, 'prune --dry-run' mode, counts only. Journal: deploy/journald/sound-sprouts.conf (MaxRetentionSec=30day, SystemMaxUse=500M), installed by install.sh with a journald restart.
- #6: built as a Child column record_attempts (default true, migration f5a1c7e3d9b2), not a ChildSettings key as first suggested: age-band moves rebuild ChildSettings from the band and would silently turn recording back on. Kid mode does not record tries yet (SPEC 15), so the switch acts at the upload route (422 recording_disabled). It covers attempt recordings only; confusion audio and probe recordings are parent-initiated.
- #7: audit_event table with no foreign keys so the delete_household event outlives the household; household delete removes the household's other events. Saving the same retention window is not logged; the retention job is not logged as events. Owner-only GET /api/households/{id}/audit-events (403 owner_only); owner_only wording made generic ('can do this'). Included in the household export as tables.audit_event.

Validation: make test green: ruff clean, pytest 1365, tsc clean, vitest 532 (no flakes this run).

Fix round 1 (review FAIL: one Medium, three Lows), SPEC 1.48.
- Medium (reused ids): household, user and child ids are never reused. Models set sqlite_autoincrement; migration a8c2e4f6b1d3 rebuilds the three tables with AUTOINCREMENT (batch recreate under the foreign_keys=OFF env) and raises each sqlite_sequence past the highest id audit_event names (household_id, user_id, child target_id). Chosen over a snapshot on the event because it also fixes child_name and by mislabelling at the source and keeps the log content-free. Tests: new household after deleting the highest one has an empty audit list and export; a later child is not named on a deleted child's event; a later login is not named on a deleted user's event; migration test (DDL, sequences, rows kept, downgrade); the step-keeps-history parametrize list has the new revision.
- Low 2: AttemptQueue.run returns when the queue was closed while a post was out, so a household delete's in-flight reply writes no keys back (outbox vitest, 404 and 401 replies).
- Low 3: delete-flow vitest for a network error and a 500 on GET /api/children and a network error on the session lookup: the delete goes through, nothing is cleared.
- Low 4: prune boundary test (folder dated today minus MEDIA_DELETED_DAYS stays, the day before goes); bad-window test covers default, sync and prune modes.
- Review note: after_commit hook ignores SAVEPOINT releases (session.in_nested_transaction() guard), with a test.
Validation: make test run 1: ruff clean, pytest 1378, tsc clean, vitest 535/536 (known children.test.tsx flake); run 2: same except the known confusion-analysis.test.tsx flake; make web-test rerun 536/536.

2026-11-11: the consent record AC moved to TASK-22 (parked, waits on the owner's go-public decision); the remaining ACs were verified in earlier rounds, so the task is closed.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The consent record AC moved to TASK-22, which is parked until the owner decides to open signup.
<!-- SECTION:FINAL_SUMMARY:END -->
