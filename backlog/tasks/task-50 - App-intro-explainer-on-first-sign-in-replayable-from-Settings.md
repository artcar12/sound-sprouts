---
id: TASK-50
title: 'App intro explainer on first sign-in, replayable from Settings'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-11 16:14'
updated_date: '2026-11-11 17:56'
labels:
  - frontend
  - ux
dependencies: []
references:
  - TASK-32
priority: medium
ordinal: 58000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The owner wants a short explainer of the whole app shown the first time a parent signs in, and a way to see it again. TASK-32 added in-context next-step tips (make a goal, approve, start practice, scoring) that can be hidden and reopened, but nothing introduces the app as a whole: what each parent area is for (children, goals, mix-ups, words and pictures, progress, how well others understand, settings), how kid mode works, and how to get back with the Grown-ups gate (three quick taps, TASK-45). Wording must come from the plain-language text dictionary (TASK-34).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The first time a user signs in, a short step-by-step intro covering the parent areas, kid mode and the Grown-ups gate opens before the children page; it can be skipped at any step
- [x] #2 Finishing or skipping the intro is remembered per user on the server, so it does not reappear on another device or after sign-out
- [x] #3 Settings has an option to show the intro again, which also turns the TASK-32 getting-started tips back on
- [x] #4 The intro is usable on a phone (fits 375px wide, keyboard and screen-reader accessible, focus moves into it and back) and its text comes from the text dictionary in both term sets
- [x] #5 Tests cover first sign-in shows it, skip and finish are remembered, and the Settings reset shows it again
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Server: User.intro_seen bool column (server default 0, so existing users, the owner included, see the intro once at their next sign-in), alembic migration adding it in place (downgrade drop rebuilds user with AUTOINCREMENT kept). Me gains intro_seen; new PATCH /api/auth/me {intro_seen} (operation updateMe) returns Me. pytest: default false, patch true/false, needs login, per user. Migration test in test_migrations.py. make types.
2. Session: SessionProvider exposes setIntroSeen(seen) that PATCHes and replaces auth.me, so the flag lives only on the server.
3. AppIntro component (web/src/parent/AppIntro.tsx): a step-by-step dialog rendered by ParentLayout while me.intro_seen is false, over a full-screen opaque panel; the rest of the layout is inert/aria-hidden. Steps: welcome, children and goals, practice areas on the child page (mix-ups, how well others understand, progress), words and pictures, settings and privacy, kid mode, the Grown-ups gate (three quick taps). Back / Next / Skip intro on every step, Done on the last; Escape skips. Focus moves to the dialog heading on open and each step; on close it goes back to the element that opened it (Settings button) or the page heading. Finish or skip PATCHes intro_seen true; a failed save shows an error and keeps the intro open. Kid routes never show it (kid mode is not inside ParentLayout).
4. Settings: a 'Show the intro again' button (Getting started section) that PATCHes display {walkthrough: true, walkthrough_seen: []} and me {intro_seen: false}, which opens the intro at once.
5. Wording: new web/src/text/parent/intro.ts in common for terms-neutral lines; the step lines that name mix-ups and how well others understand use {confusion}/{intelligibility} filled from term.confusionLog / term.intelligibility so both term sets work without new term keys. CSS phone-first (375px).
6. Tests: web/src/parent/intro.test.tsx (first sign-in shows it before the children page; skip and finish PATCH and close; not shown when seen; Settings reset shows it and re-enables tips; focus in and back; Escape skips; clinical terms); fixtures me.intro_seen true.
7. SPEC: section 6 (User.intro_seen), section 18 auth endpoint list if present, getting-started section, changelog entry.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-11-11 implementer:
- Server: User.intro_seen (bool, server default 0, so existing logins incl. the owner's see the intro once). Migration b9d4e6a2c8f1 (revises a8c2e4f6b1d3) adds it in place; the downgrade rebuild passes sqlite_autoincrement so user keeps never-reused ids. Me gains intro_seen; PATCH /api/auth/me {intro_seen} (operation updateMe, extra fields 422). pytest in test_auth.py (per user, survives a new sign-in, needs login, refuses other fields) and test_migrations.py (existing row, membership and session kept, AUTOINCREMENT kept on downgrade). make types run.
- Web: session.setIntroSeen; parent/AppIntro.tsx is a modal dialog rendered by ParentLayout while !me.intro_seen, header and main inert + aria-hidden; 7 steps (welcome, children and goals, child page areas, words and pictures, privacy and settings, practice, Grown-ups gate); Back/Next, Skip intro on every step, Done, Escape skips; focus to each step heading, back to the opener (Settings button) or the page h1 on close; a failed save keeps it open with the error. Settings gets a Getting started section with Show the intro again (PATCH display walkthrough true + seen [], then intro_seen false, which opens it at once). Text in text/parent/intro.ts (common); mix-ups and intelligibility names filled from term.confusionLog / term.intelligibility so both term sets work. Test fixture me has intro_seen true.
- Tests: web/src/parent/intro.test.tsx (11). Checked by hand in the browser at 375px against a throwaway dev DB: no horizontal scroll, longest step fits, Escape skip focuses Children h1, reload does not reopen, Settings replay opens it and focus returns to the button.
- SPEC: 6 (ER diagram + User.intro_seen), 18 (App intro), changelog 1.62.

2026-11-11 review fix: US spelling (practice) in two intro lines (a513252, TASK-79 decision); tsc clean, text.test.tsx and intro.test.tsx pass (27). Validation for the ACs: make test on e88d738 passed ruff, pytest (1465) and tsc; vitest's 14 unstarted files under machine load (load avg 140 to 600) were rerun and pass, with auto-assist.test.tsx and suggestions.test.tsx passing when rerun alone. AC1: intro.test.tsx first sign-in opens it over the children page, Skip intro on every step; AC2: test_auth.py per-user flag survives a new sign-in, intro.test.tsx skip/finish/Escape PATCH intro_seen true, not shown once seen; AC3: intro.test.tsx Settings reset opens it and PATCHes walkthrough true + seen []; AC4: browser check at 375px (no horizontal scroll), intro.test.tsx focus in and back, inert page, clinical terms, text.test.tsx key parity; AC5: the tests above.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
App intro on first sign-in: User.intro_seen (migration b9d4e6a2c8f1) exposed on /api/auth/me and set by PATCH /api/auth/me; while false, parent mode opens a seven-step modal intro (parent areas, kid mode, the Grown-ups gate), skippable at every step, with focus moved in and back and the page behind inert. Settings' Show the intro again clears the flag and turns the getting-started tips back on. Wording in text/parent/intro.ts, both term sets. Verified with pytest (auth and migration tests), vitest intro.test.tsx and text.test.tsx, tsc, and a 375px browser check. SPEC 6, 18, changelog 1.62.
<!-- SECTION:FINAL_SUMMARY:END -->
