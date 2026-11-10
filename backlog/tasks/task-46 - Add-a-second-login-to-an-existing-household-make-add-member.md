---
id: TASK-46
title: Add a second login to an existing household (make add-member)
status: To Do
assignee: []
created_date: '2026-11-10 15:47'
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
- [ ] #1 An operator command (make add-member or a scripts/ entry documented in the Makefile help) adds a login to an existing household by household id, email and role (member by default, owner allowed), creating the user with a prompted or SEED_PASSWORD-style password when the email has no login, or attaching the existing login without changing its password when it does
- [ ] #2 The command refuses an unknown household id, an invalid role and an email already a member of that household, each with a clear message and no database change, and never prints the password
- [ ] #3 A second login added as member can sign in and read, score and edit that household's children, and still cannot see another household's data (isolation tests cover a user with two memberships)
- [ ] #4 Household export's members list and the household delete rules (every user who then belongs to no household is removed, a user in another household keeps their login) hold with the added member, pinned by tests
- [ ] #5 SPEC 18 documents the command and states that signup and invites for other households stay closed; changelog entry added
- [ ] #6 Owner decision recorded in the task: whether adding or removing a member is logged as an audit event
<!-- AC:END -->
