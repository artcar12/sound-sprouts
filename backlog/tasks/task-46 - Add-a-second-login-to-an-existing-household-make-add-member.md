---
id: TASK-46
title: Add a second login to an existing household (make add-member)
status: Done
assignee:
  - '@arthurcarroll'
created_date: '2026-11-10 15:47'
updated_date: '2026-11-10 18:38'
labels:
  - follow-up
dependencies: []
priority: medium
ordinal: 54000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Two grown-ups in one home cannot both sign in: make seed always creates a new household with its own owner and refuses an email that already has a login, signup is closed by design (SPEC 18, release gate TASK-22 #7), and there is no command or UI that adds a Membership to an existing household. Children belong to the household, so a second parent sees the child only as a member of the same household. This is the household-internal case (a second parent or carer the owner trusts), separate from inviting other families, which stays behind the release gate and TASK-36 #5's consent step. Scope is an operator command run on the VM, like make seed, not a web flow: no email sending, no public signup. Keep SPEC 18 (Accounts, Households) and the audit log (TASK-36) in step: decide and document whether adding a member is an audit event.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 An operator command (make add-member or a scripts/ entry documented in the Makefile help) adds a login to an existing household by household id, email and role (member by default, owner allowed), creating the user with a prompted or SEED_PASSWORD-style password when the email has no login, or attaching the existing login without changing its password when it does
- [x] #2 The command refuses an unknown household id, an invalid role and an email already a member of that household, each with a clear message and no database change, and never prints the password
- [x] #3 A second login added as member can sign in and read, score and edit that household's children, and still cannot see another household's data (isolation tests cover a user with two memberships)
- [x] #4 Household export's members list and the household delete rules (every user who then belongs to no household is removed, a user in another household keeps their login) hold with the added member, pinned by tests
- [x] #5 SPEC 18 documents the command and states that signup and invites for other households stay closed; changelog entry added
- [x] #6 Owner decision recorded in the task: whether adding or removing a member is logged as an audit event
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Read SPEC 18/20, models, seed, data_rights, isolation and auth tests. 2. Add add_member function in app/seed.py with refusals and optional audit event. 3. Write tests for add_member (fresh email, existing email, refusals, audit transaction). 4. Write tests for two-membership user isolation and export/delete rules. 5. Add scripts/add_member.py and Makefile add-member target. 6. Write script-level tests. 7. Update SPEC 18/20 and changelog. 8. Run make test and finalize task.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented app.seed.add_member with refusals and same-transaction add_member audit event. Added scripts/add_member.py and Makefile add-member target. Tests: tests/api/test_add_member.py (8), tests/test_add_member_script.py (5), extended tests/api/test_isolation.py and tests/api/test_data_rights.py. Updated SPEC.md to 1.61. make test green: 1456 pytest + 600 vitest passed.

Audit actor decision (fix round 1): for a shell-run add, the operator acts on the household owner's behalf. The first owner membership by user id is the actor; if the household has no owner, the added login is recorded as the actor. The target is always the added login. This is now documented in SPEC 18, the changelog 1.61 line, and the Privacy page labels.

Fix round 2 (review Low): the owner audit list now shows the added login's email for add_member events while that login exists. Added target_email to AuditEventOut, resolved in list_audit_events by a single user-email lookup. Privacy page wording uses add_member_named when the email is present and falls back to Added a grown-up when it is null. Added pytest and vitest coverage for the named and gone-login cases. SPEC 18 audit bullet and changelog 1.61 amended in place.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Added make add-member (scripts/add_member.py + app.seed.add_member) to add a second login to an existing household, with refusals, audit logging, and tests covering fresh/existing emails, isolation, export/delete rules and the script. Verified with make test (1456 pytest, 600 vitest).
<!-- SECTION:FINAL_SUMMARY:END -->
