---
id: TASK-36
title: >-
  Export, delete and retention hardening, plus consent and backup-expiry
  follow-ups
status: To Do
assignee: []
created_date: '2026-11-09 02:25'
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
- [ ] #1 Household delete and retention commit the database change first and remove files after the commit; a forced commit failure leaves both the rows and the files in place (test per route: delete_household, retention run, household word delete)
- [ ] #2 After a successful household delete the device attempt queue keys (ss:attempts-*, ss:attempts-refused:*, ss:attempts-owner:*, ss:session-end:*) for that household are cleared, covered by the delete-flow vitest, and the policy draft wording about unsent tries matches
- [ ] #3 A refused household delete (reauth_failed and owner_only) leaves every table count, every media file, memberships and the user unchanged, asserted with table_counts and media_files taken before and after
- [ ] #4 The media-deleted/ prefix has an expiry (lifecycle rule or prune step) and the systemd journal has a documented retention, both described in docs/DEPLOY.md and docs/COPPA.md
- [ ] #5 Consent record for signup and invites exists once the owner has chosen the method (blocked on the TASK-22 consent decision; leave this AC unchecked until then)
- [ ] #6 Per-child "no recordings" switch is either built (kid mode and uploads respect it, tested) or explicitly dropped with a note in SPEC 18
- [ ] #7 Audit log of exports and deletes (who, when, what, no content) is either built with tests or explicitly dropped with a note in SPEC 18
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Originating tasks: TASK-22 review Lows 1 to 3 and builder Suggested follow-up tickets; TASK-15 review Low 4 (same file-before-commit ordering). Item 5 depends on the owner decisions tracked under TASK-22.
<!-- SECTION:NOTES:END -->
