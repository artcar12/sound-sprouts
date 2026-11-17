---
id: TASK-22
title: Release gate for other families
status: To Do
assignee:
  - '@claude'
created_date: '2026-11-05 19:30'
updated_date: '2026-11-17 00:39'
labels: []
milestone: m-4
dependencies: []
documentation:
  - doc-1
  - doc-2
  - doc-3
ordinal: 22000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Everything required before inviting other households (SPEC.md section 18 release gate), plus the second restore test from section 19.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Data export and delete per household and per child
- [x] #2 Recording retention controls
- [ ] #3 Privacy policy and terms published
- [ ] #4 Children's-privacy obligations (COPPA) reviewed
- [ ] #5 LLM provider switched to Anthropic or another provider with acceptable data terms
- [ ] #6 Restore test repeated before inviting anyone
- [ ] #7 Once every item above is done, signup or an invite path for other households is opened (signup stays closed until then, SPEC.md section 18)
- [ ] #8 Consent record (who, when, method, notice version) is built into signup or invites once the owner chooses the consent method (moved from TASK-36 #5)
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Scope (coordinator): build and check #1 and #2; drafts for #3 and #4 left unchecked for the owner; #5, #6, #7 untouched.
1. Tests first (SPEC 20): export content and isolation, household delete completeness (every table, every file), child delete completeness, retention windows and the keep default, settings read of old rows; vitest for export and delete buttons, confirm dialogs, retention control, policy and terms pages and their links.
2. app/data_rights.py: rows per child and per household across every table, zip export (data.json, media/, README.txt), household delete (rows, files, memberships, users left with no household, session ended). Routes in app/api/data_rights.py.
3. app/retention.py: household recording retention in Household.settings (keep, 30 days, 90 days, 1 year), job deleting child voice recordings older than the window, CLI and systemd timer, run at startup. GET/PATCH route.
4. Parent UI: export on child page and Privacy page, household delete with password re-auth and confirm, retention control in Settings, public /privacy and /terms pages (draft) linked from login and Privacy.
5. docs/COPPA.md (engineering review, not legal advice), SPEC 6/17/18/19 and 1.46 changelog, DEPLOY.md timer note.
6. make types, make test, commit.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Built (TASK-22, SPEC 1.46): AC #1 and #2 checked; #3 and #4 drafted for the owner and left unchecked; #5, #6, #7 not touched. Task stays In Progress.

AC #1 Export and delete:
- GET /api/children/{child_id}/export and GET /api/households/{household_id}/export: streamed zip, private no-store, nosniff, filename by id and date only. data.json (format sound-sprouts-export v1, scope, exported_at, household object for a household export, tables: one list per table), media/<key>.<ext>, README.txt. Left out: password hashes, auth sessions, rater tokens (expiry kept). app/data_rights.py names every table as exported or not; a test fails on a new table in neither.
- DELETE /api/households/{household_id} with {password}: owner only (403 owner_only), password re-checked (403 reauth_failed). Decision: password re-auth rather than a typed phrase, so a stolen cookie or open tab alone can't delete. Deletes files (whole household media folder), memberships, household row (DB cascade does the rest), users left with no household (their logins cascade), clears the cookie. A user in another household keeps their login.
- Completeness tests: tests/api/test_data_rights.py fills every table for the household (second household present) and checks every table count and the media folder return exactly to the before state; same for a fully filled child. test_children.py delete test extended.
- UI: child page data section (download link), Privacy page household section (download, policy links, owner-only delete with confirm and password, then signs out).

AC #2 Retention:
- Decision: stored in the existing Household.settings JSON column (recording_retention), so no migration (missing or unknown reads as keep). keep (default) / 30_days / 90_days / 1_year.
- Decision: covers the child's voice: attempt_recording, confusion_audio and probe media. Parent word recordings and pictures excluded. A probe recording on a live rater link waits for the link to end.
- app/retention.py deletes file and media row, clears Attempt.recording_key / ConfusionEntry.audio_key / IntelligibilityProbe.recording_key; attempt, score, auto suggestion, entry, probe and ratings stay. Counts-only logging.
- Runs at app startup, daily via deploy/systemd/sound-sprouts-retention.timer (03:00, before the 03:30 media sync; enabled by hand once the DB exists, like the backups, because the CLI must never create an empty DB on a fresh VM before restore), and immediately for one household on PATCH /api/households/{id}/retention (answers removed count).
- Settings UI: four radios; a shorter window asks first.

AC #3 (draft, unchecked): /privacy and /terms public pages with a draft banner, text in web/src/text/policy.ts; bracketed items for the owner.
AC #4 (draft, unchecked): docs/COPPA.md engineering review, not legal advice, with an owner checklist.

What remains for the owner:
- #3: fill the bracketed items in web/src/text/policy.ts (owner name, contact email, server region, LLM and speech providers with links to their data terms, deleted-media backup period, log retention period, COPPA statement, liability and governing law, publish date), remove the draft banner, publish.
- #4: lawyer review of docs/COPPA.md; decisions in its checklist: consent method, separate consent for LLM and scoring helper disclosure, default retention (2025 Rule bars indefinite retention; default is keep), inactive-household policy, media-deleted/ backup expiry, journal retention, written security program, provider data terms (Linode, Cloudflare, LLM, Azure).
- #5: pick the provider (SPEC 2 plans anthropic/claude-sonnet-5-5), run make llm-eval MODEL=... with the key, set LLM_MODEL and LLM_API_KEY in /etc/sound-sprouts/.env, restart, update SPEC 2 and 16 and the policy.
- #6: run the restore drill in docs/DEPLOY.md (Restore drill, fresh VM, steps 1 to 8), then on the drill VM also enable sound-sprouts-retention.timer, and record the result in the Restore test log.
- On the VM once: copy the new units (re-run deploy/install.sh) and systemctl enable --now sound-sprouts-retention.timer.
- #7: after #3 to #6, decide signup or invites (needs the consent step from #4).

Verification: make test green (ruff, pytest 1339, tsc, vitest 524).

2026-11-11 owner decision: not opening to other families soon. Parked in To Do until the owner decides to go public. LLM provider stays opencode_go/deepseek-v4-pro for now (TASK-28 notes). TASK-36 #5 (consent record) moved here as the last AC.

TASK-109 (2026-11-16): the docs moved into Backlog. docs/SPEC.md is doc-1 ("SPEC n" means doc-1 section n), docs/DEPLOY.md is doc-2, docs/COPPA.md is doc-3, docs/plans/kid-mode-try-capture.md is doc-4. Paths to those files above refer to these docs.
<!-- SECTION:NOTES:END -->
